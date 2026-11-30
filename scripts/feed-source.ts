// Finds, downloads and unpacks the GTFS Schedule feed published by the Victorian
// Department of Transport and Planning. The download is an archive holding one nested
// feed archive per transport mode; V/Line trains are `1/google_transit.zip`.

import { createWriteStream } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { strFromU8, unzipSync } from "fflate";
import type { Feed } from "../src/core/timetable.ts";
import type { FeedFiles } from "./gtfs-timetable.ts";

const CKAN_URL = "https://opendata.transport.vic.gov.au/api/3/action/package_show?id=gtfs-schedule";

/** Used when the open data portal's catalogue can't be reached or doesn't list the feed. */
const FALLBACK_FEED_URL =
  "https://opendata.transport.vic.gov.au/dataset/3f4e292e-7f8a-4ffe-831f-1953be0fe448/resource/8af7737c-5c9e-4022-aa98-911aa04370a7/download/gtfs.zip";

const VLINE_TRAIN_FEED = "1/google_transit.zip";

/** shapes.txt is about 172 MB and nothing in the timetable uses it. */
const SKIPPED_FILES = new Set(["shapes.txt"]);

/** A generic client name: the request carries no personal details. */
const HEADERS = { "User-Agent": "vtime-timetable-builder" };

const LOOKUP_TIMEOUT_MS = 30_000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

const log = (message: string) => {
  console.error(message);
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The feed's download address from the portal's catalogue, or the known address if that fails. */
export async function findFeedUrl(): Promise<string> {
  try {
    const response = await fetch(CKAN_URL, {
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
        log(`Feed URL from the catalogue: ${resource.url}`);
        return resource.url;
      }
    }
    throw new Error("no ZIP resource listed");
  } catch (error) {
    log(`Catalogue lookup failed (${error instanceof Error ? error.message : String(error)})`);
    log(`Feed URL (fallback): ${FALLBACK_FEED_URL}`);
    return FALLBACK_FEED_URL;
  }
}

function feedHeaders(response: Response): Feed {
  return {
    etag: response.headers.get("etag") ?? "",
    lastModified: response.headers.get("last-modified") ?? "",
  };
}

/** The feed's ETag and Last-Modified, from a HEAD request. */
export async function headFeed(url: string): Promise<Feed> {
  const response = await fetch(url, {
    method: "HEAD",
    headers: HEADERS,
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`HEAD ${url} failed: HTTP ${String(response.status)}`);
  }
  return feedHeaders(response);
}

async function downloadOnce(url: string, path: string): Promise<Feed> {
  const response = await fetch(url, {
    headers: HEADERS,
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  });
  if (!response.ok || response.body === null) {
    throw new Error(`GET ${url} failed: HTTP ${String(response.status)}`);
  }
  // The DOM and Node typings describe the same web stream differently.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const body = response.body as unknown as WebReadableStream<Uint8Array>;
  await pipeline(Readable.fromWeb(body), createWriteStream(path));
  return feedHeaders(response);
}

/** Downloads the feed to `path`, retrying once, and returns its caching headers. */
export async function downloadFeed(url: string, path: string): Promise<Feed> {
  try {
    return await downloadOnce(url, path);
  } catch (error) {
    log(
      `Download failed (${error instanceof Error ? error.message : String(error)}); retrying once`,
    );
    return await downloadOnce(url, path);
  }
}

/** The text files of a single feed archive, without shapes.txt. */
function unzipFeed(data: Uint8Array): Map<string, string> {
  const entries = unzipSync(data, {
    filter: (file) =>
      file.name.endsWith(".txt") && !SKIPPED_FILES.has(file.name.split("/").at(-1) ?? ""),
  });
  const files = new Map<string, string>();
  for (const [name, content] of Object.entries(entries)) {
    files.set(name.split("/").at(-1) ?? name, strFromU8(content));
  }
  return files;
}

/**
 * The V/Line train feed's files from a zip: either the full multi-mode download (the
 * nested `1/google_transit.zip` is used) or a single feed archive.
 */
export function readFeedZip(data: Uint8Array): Map<string, string> {
  const outer = unzipSync(data, { filter: (file) => file.name === VLINE_TRAIN_FEED });
  return unzipFeed(Object.hasOwn(outer, VLINE_TRAIN_FEED) ? outer[VLINE_TRAIN_FEED] : data);
}

/** The feed's files from an extracted folder or a zip file. */
export async function readLocalFeed(path: string): Promise<FeedFiles> {
  if ((await stat(path)).isDirectory()) {
    const files = new Map<string, string>();
    for (const name of await readdir(path)) {
      if (name.endsWith(".txt") && !SKIPPED_FILES.has(name)) {
        files.set(name, await readFile(join(path, name), "utf8"));
      }
    }
    return files;
  }
  return readFeedZip(await readFile(path));
}
