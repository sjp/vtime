import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { strToU8, zipSync } from "fflate";
import { downloadFeed, findFeed, readFeedZip } from "./feed-source.ts";

const CATALOGUE =
  "https://opendata.transport.vic.gov.au/api/3/action/package_show?id=gtfs-schedule";
const FALLBACK =
  "https://opendata.transport.vic.gov.au/dataset/3f4e292e-7f8a-4ffe-831f-1953be0fe448/resource/8af7737c-5c9e-4022-aa98-911aa04370a7/download/gtfs.zip";
const LISTED = "https://opendata.transport.vic.gov.au/dataset/x/resource/y/download/gtfs.zip";

const MB = 1024 * 1024;

/** Runs `run` with console.error captured, and returns what it logged. */
async function quietly(run: () => Promise<unknown>): Promise<string[]> {
  const logged: string[] = [];
  const error = console.error;
  console.error = (line: string) => {
    logged.push(line);
  };
  try {
    await run();
  } finally {
    console.error = error;
  }
  return logged;
}

function catalogue(url: string): Response {
  return Response.json({ result: { resources: [{ format: "ZIP", url }] } });
}

/** A fake fetch: the catalogue lists `listed`, and HEAD answers 200 for the URLs in `up`. */
function fakeFetch(listed: string, up: string[]) {
  const requests: string[] = [];
  const fetcher = (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    requests.push(`${init?.method ?? "GET"} ${url}`);
    if (url === CATALOGUE) {
      return Promise.resolve(catalogue(listed));
    }
    return Promise.resolve(
      new Response(null, {
        status: up.includes(url) ? 200 : 404,
        headers: { etag: `"${url.length.toString()}"` },
      }),
    );
  };
  return { fetcher, requests };
}

/**
 * Overwrites the uncompressed size stated for every entry, in each header that has one. fflate
 * rejects a deflated entry stated to unpack to more than deflate could produce, before any
 * limit of ours is checked, so a zip stated to be larger than it is stores its entries.
 */
function stateSize(zip: Uint8Array, size: number): Uint8Array {
  const copy = zip.slice();
  const view = new DataView(copy.buffer);
  for (let i = 0; i + 4 <= copy.length; i++) {
    const signature = view.getUint32(i, true);
    if (signature === 0x02_01_4b_50) {
      view.setUint32(i + 24, size, true);
    } else if (signature === 0x04_03_4b_50) {
      view.setUint32(i + 22, size, true);
    }
  }
  return copy;
}

const FEED_ZIP = zipSync(
  {
    "stops.txt": strToU8("stop_id\n1\n"),
    "trips.txt": strToU8("trip_id\nT\n"),
    "shapes.txt": strToU8("shape_id\nS\n"),
    "agency.txt": strToU8("agency_id\nA\n"),
  },
  { level: 0 },
);

await test("the catalogue's feed URL is used when it answers a HEAD request", async () => {
  const { fetcher } = fakeFetch(LISTED, [LISTED, FALLBACK]);
  let found: Awaited<ReturnType<typeof findFeed>> | undefined;
  const logged = await quietly(async () => {
    found = await findFeed(fetcher);
  });
  assert.equal(found?.url, LISTED);
  assert.ok(logged.some((line) => line.includes(`from the catalogue: ${LISTED}`)));
});

await test("a catalogue URL that isn't https on the portal is never requested", async () => {
  for (const bad of [
    "http://opendata.transport.vic.gov.au/gtfs.zip",
    "https://example.com/gtfs.zip",
    "https://opendata.transport.vic.gov.au.example.com/gtfs.zip",
    "file:///etc/passwd",
    "not a url",
  ]) {
    const { fetcher, requests } = fakeFetch(bad, [bad, FALLBACK]);
    let found: Awaited<ReturnType<typeof findFeed>> | undefined;
    const logged = await quietly(async () => {
      found = await findFeed(fetcher);
    });
    assert.equal(found?.url, FALLBACK, bad);
    assert.deepEqual(requests, [`GET ${CATALOGUE}`, `HEAD ${FALLBACK}`], bad);
    assert.ok(logged.some((line) => line.includes("Feed URL (fallback)")));
  }
});

await test("the known feed URL is used when the catalogue's fails its HEAD request", async () => {
  const { fetcher, requests } = fakeFetch(LISTED, [FALLBACK]);
  let found: Awaited<ReturnType<typeof findFeed>> | undefined;
  const logged = await quietly(async () => {
    found = await findFeed(fetcher);
  });
  assert.deepEqual(found, {
    url: FALLBACK,
    feed: { etag: `"${FALLBACK.length.toString()}"`, lastModified: "" },
  });
  assert.deepEqual(requests, [`GET ${CATALOGUE}`, `HEAD ${LISTED}`, `HEAD ${FALLBACK}`]);
  assert.ok(logged.some((line) => line.includes(`Feed URL (fallback): ${FALLBACK}`)));
});

await test("finding the feed fails when neither URL answers", async () => {
  const { fetcher } = fakeFetch(LISTED, []);
  await quietly(async () => {
    await assert.rejects(findFeed(fetcher), /HEAD .* failed: HTTP 404/);
  });
});

await test("a download whose stated length is over the limit fails without retrying", async () => {
  let requests = 0;
  const fetcher = () => {
    requests++;
    return Promise.resolve(
      new Response("x".repeat(100), { headers: { "content-length": String(2000 * MB) } }),
    );
  };
  const dir = mkdtempSync(join(tmpdir(), "vtime-feed-"));
  try {
    const path = join(dir, "gtfs.zip");
    await assert.rejects(
      downloadFeed(FALLBACK, path, { fetcher: fetcher as unknown as typeof fetch }),
      /The feed is 2000\.0 MB, over the 1024\.0 MB download limit/,
    );
    assert.equal(requests, 1);
    assert.equal(existsSync(path), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("a download that runs past the limit is stopped", async () => {
  let requests = 0;
  const fetcher = () => {
    requests++;
    return Promise.resolve(new Response(new Uint8Array(5000)));
  };
  const dir = mkdtempSync(join(tmpdir(), "vtime-feed-"));
  try {
    const path = join(dir, "gtfs.zip");
    await assert.rejects(
      downloadFeed(FALLBACK, path, { fetcher: fetcher as unknown as typeof fetch, maxBytes: 4096 }),
      /passed the 0\.0 MB limit/,
    );
    assert.equal(requests, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("a download within the limit is written in full", async () => {
  const fetcher = () =>
    Promise.resolve(new Response(new Uint8Array(4096).fill(7), { headers: { etag: '"e"' } }));
  const dir = mkdtempSync(join(tmpdir(), "vtime-feed-"));
  try {
    const path = join(dir, "gtfs.zip");
    const feed = await downloadFeed(FALLBACK, path, {
      fetcher: fetcher as unknown as typeof fetch,
      maxBytes: 4096,
    });
    assert.deepEqual(feed, { etag: '"e"', lastModified: "" });
    assert.equal(readFileSync(path).length, 4096);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("only the feed files the build reads are unpacked", () => {
  assert.deepEqual([...readFeedZip(FEED_ZIP).keys()].toSorted(), ["stops.txt", "trips.txt"]);
  const nested = zipSync({ "1/google_transit.zip": FEED_ZIP, "2/google_transit.zip": FEED_ZIP });
  assert.deepEqual([...readFeedZip(nested).keys()].toSorted(), ["stops.txt", "trips.txt"]);
});

await test("a feed file stated to unpack to over the limit for one file fails", () => {
  assert.throws(
    () => readFeedZip(stateSize(FEED_ZIP, 300 * MB)),
    /stops\.txt would unpack to 300\.0 MB, over the 256\.0 MB limit for one file/,
  );
});

await test("a nested feed archive stated to unpack to over the limit fails", () => {
  const nested = stateSize(zipSync({ "1/google_transit.zip": FEED_ZIP }, { level: 0 }), 300 * MB);
  assert.throws(() => readFeedZip(nested), /1\/google_transit\.zip would unpack to 300\.0 MB/);
});

await test("feed files that together unpack to over the limit fail", () => {
  const files = zipSync(
    {
      "stops.txt": strToU8("a"),
      "trips.txt": strToU8("b"),
      "routes.txt": strToU8("c"),
    },
    { level: 0 },
  );
  assert.throws(
    () => readFeedZip(stateSize(files, 200 * MB)),
    /The feed's files would unpack to over the 512\.0 MB limit/,
  );
});

await test("a feed file never unpacks to more than its stated size", () => {
  const files = readFeedZip(stateSize(zipSync({ "stops.txt": new Uint8Array(MB) }), 10));
  assert.equal(files.get("stops.txt")?.length, 10);
});
