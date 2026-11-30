// Finds stations by what someone types into a station picker. Matching ignores case and
// accents, and ranks a match at the start of the name first, then at the start of a
// word, then anywhere else. A station's code also matches when typed in full.

/** The part of a station a search reads. */
export interface Searchable {
  code: string;
  name: string;
}

interface StationMatch {
  /** The station's index in the list searched. */
  index: number;
  /**
   * Where the query appears in the station's name, as [start, end) offsets into the
   * name, or undefined when only the code matched.
   */
  highlight: readonly [start: number, end: number] | undefined;
}

const COMBINING_MARKS = /\p{Mn}/gu;

function fold(text: string): string {
  return text.normalize("NFD").replace(COMBINING_MARKS, "").toLowerCase();
}

/**
 * Folds `text` to lower case without accents, keeping for each folded character the
 * offset of the character in `text` it came from, so a match can be highlighted in the
 * original.
 */
function foldWithOffsets(text: string): { folded: string; offsets: number[] } {
  let folded = "";
  const offsets: number[] = [];
  let offset = 0;
  for (const char of text) {
    const part = fold(char);
    folded += part;
    // Folding can change a character's length, so every folded unit maps back to it.
    while (offsets.length < folded.length) {
      offsets.push(offset);
    }
    offset += char.length;
  }
  offsets.push(offset);
  return { folded, offsets };
}

/** The query as it's compared: folded, trimmed and with single spaces. */
function foldQuery(query: string): string {
  return fold(query).trim().replace(/\s+/g, " ");
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

/** Where a word starts in `folded` at or after `from`, or -1. */
function wordStartIndex(folded: string, query: string, from: number): number {
  for (let at = folded.indexOf(query, from); at !== -1; at = folded.indexOf(query, at + 1)) {
    if (at === 0 || !WORD_CHAR.test(folded.charAt(at - 1))) {
      return at;
    }
  }
  return -1;
}

/** Lower ranks list first. */
const CODE = 0;
const NAME_START = 1;
const WORD_START = 2;
const SUBSTRING = 3;

/**
 * The stations matching `query`, best first and A–Z within each rank. A blank query
 * matches nothing: the picker shows its own list then.
 */
export function searchStations(stations: readonly Searchable[], query: string): StationMatch[] {
  const wanted = foldQuery(query);
  if (wanted === "") {
    return [];
  }
  const ranked: (StationMatch & { rank: number })[] = [];
  stations.forEach((station, index) => {
    const { folded, offsets } = foldWithOffsets(station.name);
    const codeMatches = fold(station.code) === wanted;
    const at = folded.indexOf(wanted);
    const wordAt = at === -1 ? -1 : wordStartIndex(folded, wanted, at);
    const start = wordAt === -1 ? at : wordAt;
    const highlight =
      start === -1 ? undefined : ([offsets[start], offsets[start + wanted.length]] as const);
    let rank: number | undefined;
    if (codeMatches) {
      rank = CODE;
    } else if (at === 0) {
      rank = NAME_START;
    } else if (wordAt !== -1) {
      rank = WORD_START;
    } else if (at !== -1) {
      rank = SUBSTRING;
    }
    if (rank !== undefined) {
      ranked.push({ index, highlight, rank });
    }
  });
  return ranked
    .toSorted(
      (a, b) =>
        a.rank - b.rank || stations[a.index].name.localeCompare(stations[b.index].name, "en"),
    )
    .map(({ index, highlight }) => ({ index, highlight }));
}
