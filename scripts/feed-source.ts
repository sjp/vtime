// Finds, downloads and unpacks the GTFS Schedule feed published by the Victorian
// Department of Transport and Planning. The download is an archive holding one nested
// feed archive per transport mode; V/Line trains are `1/google_transit.zip`.
//
// The download and what it unpacks to are capped, so a wrong resource or a zip bomb fails
// the build quickly with a clear message instead of using up the runner's memory.

import { createWriteStream } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { strFromU8, unzipSync } from "fflate";
import type { Feed } from "../src/core/timetable.ts";
import { FEED_FILES, type FeedFiles } from "./gtfs-timetable.ts";

const CKAN_URL = "https://opendata.transport.vic.gov.au/api/3/action/package_show?id=gtfs-schedule";

/** Used when the open data portal's catalogue can't be reached, doesn't list the feed, or lists one that fails. */
const FALLBACK_FEED_URL =
  "https://opendata.transport.vic.gov.au/dataset/3f4e292e-7f8a-4ffe-831f-1953be0fe448/resource/8af7737c-5c9e-4022-aa98-911aa04370a7/download/gtfs.zip";

/**
 * The hosts the feed may be downloaded from, over https only: the open data portal. If the
 * portal starts redirecting downloads to another host, that host must be added here.
 */
const FEED_HOSTS: ReadonlySet<string> = new Set(["opendata.transport.vic.gov.au"]);

const VLINE_TRAIN_FEED = "1/google_transit.zip";

const MB = 1024 * 1024;

/** The largest download accepted. The full multi-mode feed is about 300 MB. */
const MAX_DOWNLOAD_BYTES = 1024 * MB;

/**
 * The most any one archive entry may unpack to. The V/Line train feed archive is about
 * 45 MB, and its largest file the build reads (stop_times.txt) about 11 MB.
 */
const MAX_ENTRY_BYTES = 256 * MB;

/** The most the entries unpacked from one archive may add up to. */
const MAX_UNPACKED_BYTES = 512 * MB;

/** A generic client name: the request carries no personal details. */
const HEADERS = { "User-Agent": "vtime-timetable-builder" };

const LOOKUP_TIMEOUT_MS = 30_000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

type Fetch = typeof fetch;

/** An input over one of the size limits. Retrying won't help, so the download isn't retried. */
class SizeLimitError extends Error {
  override name = "SizeLimitError";
}

const log = (message: string) => {
  console.error(message);
};

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function megabytes(bytes: number): string {
  return `${(bytes / MB).toFixed(1)} MB`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Throws unless `url` is an https address on one of the feed's hosts. */
function checkFeedUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`${JSON.stringify(url)} isn't a valid URL`);
  }
  if (parsed.protocol !== "https:" || !FEED_HOSTS.has(parsed.hostname)) {
    throw new Error(`${url} isn't an https address on ${[...FEED_HOSTS].join(" or ")}`);
  }
}

/** The feed's download address from the portal's catalogue. */
async function catalogueFeedUrl(fetcher: Fetch): Promise<string> {
  const response = await fetcher(CKAN_URL, {
    headers: HEADERS,
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${String(response.status)}`);
  }
  const body: unknown = await response.json();
  const result = isRecord(body) ? body.result : undefined;
  const resources = isRecord(result) && Array.isArray(result.resources) ? result.resources : [];
  for (const resource of resources) {
    if (
      isRecord(resource) &&
      typeof resource.format === "string" &&
      resource.format.toUpperCase() === "ZIP" &&
      typeof resource.url === "string"
    ) {
      checkFeedUrl(resource.url);
      return resource.url;
    }
  }
  throw new Error("no ZIP resource listed");
}

/** Throws if a response was redirected to a host the feed isn't expected on. */
function checkFinalUrl(response: Response): void {
  if (response.url !== "") {
    try {
      checkFeedUrl(response.url);
    } catch (error) {
      throw new Error(`redirected: ${describe(error)}`, { cause: error });
    }
  }
}

function feedHeaders(response: Response): Feed {
  return {
    etag: response.headers.get("etag") ?? "",
    lastModified: response.headers.get("last-modified") ?? "",
  };
}

/** The feed's ETag and Last-Modified, from a HEAD request. */
async function headFeed(url: string, fetcher: Fetch): Promise<Feed> {
  const response = await fetcher(url, {
    method: "HEAD",
    headers: HEADERS,
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`HEAD ${url} failed: HTTP ${String(response.status)}`);
  }
  checkFinalUrl(response);
  return feedHeaders(response);
}

/**
 * The feed's download address and caching headers. The address is the one the portal's
 * catalogue lists, if that is an https address on the portal and answers a HEAD request,
 * and the known address otherwise.
 */
export async function findFeed(fetcher: Fetch = fetch): Promise<{ url: string; feed: Feed }> {
  let url: string | undefined;
  try {
    url = await catalogueFeedUrl(fetcher);
  } catch (error) {
    log(`Catalogue lookup failed (${describe(error)})`);
  }
  if (url !== undefined && url !== FALLBACK_FEED_URL) {
    try {
      const feed = await headFeed(url, fetcher);
      log(`Feed URL from the catalogue: ${url}`);
      return { url, feed };
    } catch (error) {
      log(`The catalogue's feed URL ${url} failed (${describe(error)})`);
    }
  }
  const feed = await headFeed(FALLBACK_FEED_URL, fetcher);
  log(
    url === FALLBACK_FEED_URL
      ? `Feed URL from the catalogue: ${url}`
      : `Feed URL (fallback): ${FALLBACK_FEED_URL}`,
  );
  return { url: FALLBACK_FEED_URL, feed };
}

/** Passes bytes through, failing once more than `maxBytes` have gone by. */
function byteLimit(maxBytes: number): Transform {
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      seen += chunk.length;
      if (seen > maxBytes) {
        callback(
          new SizeLimitError(
            `The feed download passed the ${megabytes(maxBytes)} limit, so it was stopped`,
          ),
        );
      } else {
        callback(null, chunk);
      }
    },
  });
}

interface DownloadOptions {
  fetcher?: Fetch;
  /** The largest download accepted, in bytes. */
  maxBytes?: number;
}

async function downloadOnce(
  url: string,
  path: string,
  fetcher: Fetch,
  maxBytes: number,
): Promise<Feed> {
  const response = await fetcher(url, {
    headers: HEADERS,
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  });
  if (!response.ok || response.body === null) {
    throw new Error(`GET ${url} failed: HTTP ${String(response.status)}`);
  }
  // The DOM and Node typings describe the same web stream differently.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const body = response.body as unknown as WebReadableStream<Uint8Array>;
  const length = Number(response.headers.get("content-length") ?? "");
  if (length > maxBytes) {
    await body.cancel();
    throw new SizeLimitError(
      `The feed is ${megabytes(length)}, over the ${megabytes(maxBytes)} download limit`,
    );
  }
  checkFinalUrl(response);
  await pipeline(Readable.fromWeb(body), byteLimit(maxBytes), createWriteStream(path));
  return feedHeaders(response);
}

/** Downloads the feed to `path`, retrying once, and returns its caching headers. */
export async function downloadFeed(
  url: string,
  path: string,
  { fetcher = fetch, maxBytes = MAX_DOWNLOAD_BYTES }: DownloadOptions = {},
): Promise<Feed> {
  try {
    return await downloadOnce(url, path, fetcher, maxBytes);
  } catch (error) {
    if (error instanceof SizeLimitError) {
      throw error;
    }
    log(`Download failed (${describe(error)}); retrying once`);
    return await downloadOnce(url, path, fetcher, maxBytes);
  }
}

/**
 * Unpacks the entries of a zip that `wanted` accepts. Their sizes are checked against the
 * limits before anything is unpacked, and an entry never unpacks to more than its stated
 * size, so the limits hold even for a zip that misstates them.
 */
function unzipLimited(
  data: Uint8Array,
  wanted: (name: string) => boolean,
): Record<string, Uint8Array> {
  let total = 0;
  return unzipSync(data, {
    filter: (file) => {
      if (!wanted(file.name)) {
        return false;
      }
      if (file.originalSize > MAX_ENTRY_BYTES) {
        throw new SizeLimitError(
          `${file.name} would unpack to ${megabytes(file.originalSize)}, over the ${megabytes(MAX_ENTRY_BYTES)} limit for one file`,
        );
      }
      total += file.originalSize;
      if (total > MAX_UNPACKED_BYTES) {
        throw new SizeLimitError(
          `The feed's files would unpack to over the ${megabytes(MAX_UNPACKED_BYTES)} limit`,
        );
      }
      return true;
    },
  });
}

function baseName(path: string): string {
  return path.split("/").at(-1) ?? path;
}

/** The text files the build reads from a single feed archive. */
function unzipFeed(data: Uint8Array): Map<string, string> {
  const entries = unzipLimited(data, (name) => FEED_FILES.has(baseName(name)));
  const files = new Map<string, string>();
  for (const [name, content] of Object.entries(entries)) {
    files.set(baseName(name), strFromU8(content));
  }
  return files;
}

/**
 * The V/Line train feed's files from a zip: either the full multi-mode download (the
 * nested `1/google_transit.zip` is used) or a single feed archive.
 */
export function readFeedZip(data: Uint8Array): Map<string, string> {
  if (data.length > MAX_DOWNLOAD_BYTES) {
    throw new SizeLimitError(
      `The feed is ${megabytes(data.length)}, over the ${megabytes(MAX_DOWNLOAD_BYTES)} limit`,
    );
  }
  const outer = unzipLimited(data, (name) => name === VLINE_TRAIN_FEED);
  return unzipFeed(Object.hasOwn(outer, VLINE_TRAIN_FEED) ? outer[VLINE_TRAIN_FEED] : data);
}

/** The feed's files from an extracted folder or a zip file. */
export async function readLocalFeed(path: string): Promise<FeedFiles> {
  const info = await stat(path);
  if (info.isDirectory()) {
    const files = new Map<string, string>();
    for (const name of await readdir(path)) {
      if (FEED_FILES.has(name)) {
        files.set(name, await readFile(join(path, name), "utf8"));
      }
    }
    return files;
  }
  if (info.size > MAX_DOWNLOAD_BYTES) {
    throw new SizeLimitError(
      `${path} is ${megabytes(info.size)}, over the ${megabytes(MAX_DOWNLOAD_BYTES)} limit`,
    );
  }
  return readFeedZip(await readFile(path));
}
