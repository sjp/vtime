// What the app remembers between visits, in localStorage under keys starting "vtime:".
// Each value is JSON with a version, `{"v":1,…}`, and anything unrecognised is ignored,
// so a future format change can't break an older copy of the app. Storage can throw (in
// some private browsing modes, or when it's full or disabled), and the app works the
// same without it, just forgetting between visits.

import type { View } from "../core/query.ts";

export interface Pair {
  from: string;
  to: string;
}

/** Two stations, either of which may not be chosen yet. */
export interface PartialPair {
  from?: string | undefined;
  to?: string | undefined;
}

/** How many recent pairs are kept. */
const MAX_RECENTS = 6;

const LAST = "vtime:last";
const RECENTS = "vtime:recents";
const VIEW = "vtime:view";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPair(value: unknown): value is Pair {
  return isRecord(value) && typeof value["from"] === "string" && typeof value["to"] === "string";
}

/** The stored value of a key if it is version-1 JSON, otherwise undefined. */
function read(key: string): Record<string, unknown> | undefined {
  try {
    const text = localStorage.getItem(key);
    if (text === null) {
      return undefined;
    }
    const value: unknown = JSON.parse(text);
    return isRecord(value) && value["v"] === 1 ? value : undefined;
  } catch {
    return undefined;
  }
}

function write(key: string, value: Record<string, unknown>): void {
  try {
    localStorage.setItem(key, JSON.stringify({ v: 1, ...value }));
  } catch {
    // Not remembering is the best the app can do.
  }
}

/** The last stations searched, either of which may be missing. */
export function readLast(): PartialPair {
  const value = read(LAST);
  const pick = (key: string) => {
    const code = value?.[key];
    return typeof code === "string" ? code : undefined;
  };
  const last: PartialPair = {};
  const from = pick("from");
  const to = pick("to");
  if (from !== undefined) {
    last.from = from;
  }
  if (to !== undefined) {
    last.to = to;
  }
  return last;
}

export function writeLast(last: PartialPair): void {
  write(LAST, { from: last.from, to: last.to });
}

/** Recently searched pairs, most recent first. */
export function readRecents(): Pair[] {
  const pairs = read(RECENTS)?.["pairs"];
  return Array.isArray(pairs)
    ? pairs.filter((pair) => isPair(pair)).map(({ from, to }) => ({ from, to }))
    : [];
}

function samePair(a: Pair, b: Pair): boolean {
  return a.from === b.from && a.to === b.to;
}

/**
 * The recent pairs with `pair` moved or added to the front, keeping the most recent
 * MAX_RECENTS distinct pairs. A pair and its reverse are different journeys.
 */
export function withRecent(recents: readonly Pair[], pair: Pair): Pair[] {
  return [pair, ...recents.filter((recent) => !samePair(recent, pair))].slice(0, MAX_RECENTS);
}

export function withoutRecent(recents: readonly Pair[], pair: Pair): Pair[] {
  return recents.filter((recent) => !samePair(recent, pair));
}

export function writeRecents(recents: readonly Pair[]): void {
  write(RECENTS, { pairs: recents.map(({ from, to }) => ({ from, to })) });
}

/** The last tab used, or undefined if none is stored. */
export function readView(): View | undefined {
  const view = read(VIEW)?.["view"];
  return view === "trains" || view === "board" ? view : undefined;
}

export function writeView(view: View): void {
  write(VIEW, { view });
}
