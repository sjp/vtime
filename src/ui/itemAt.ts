/**
 * The item at `index`, for an index the caller knows is in range, such as a station or
 * trip index from the timetable, whose indexes are all checked when it loads. It throws
 * rather than returning undefined, so a broken index fails where it's read.
 */
export function itemAt<T>(list: readonly T[], index: number): T {
  const item = list[index];
  if (item === undefined) {
    throw new RangeError(`No item at index ${String(index)} of ${String(list.length)}`);
  }
  return item;
}
