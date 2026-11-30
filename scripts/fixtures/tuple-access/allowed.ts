// Nothing here reads a trip or stop tuple by position.

type Stop = [station: number, arr: number, dep: number, flags: number];

declare function stopDep(stop: Stop | undefined): number;

export function allowed(stops: Stop[], items: string[], text: string): number {
  const trip = /^(\d+)\.(\w+)$/.exec(text);
  const count = trip === null ? 0 : Number(trip[1]);
  const pairs = [...new Map([["a", 1]])].map(([key, value]) => key.length + value);
  return stopDep(stops[0]) + count + pairs.length + (items[0]?.length ?? 0);
}
