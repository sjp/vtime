// Each function reads a trip or stop tuple by position, and should be reported.

type Stop = [station: number, arr: number, dep: number, flags: number];
type Trip = [string, number, 0 | 1, string, string, Stop[]];

export function single(trip: Trip, firstStop: Stop): number {
  return trip[1] + firstStop[2];
}

export function element(timetable: { trips: Trip[] }, stops: Stop[]): number {
  return timetable.trips.length + (stops[0]?.[0] ?? 0) + stops.length;
}

export function nested(trips: Trip[], t: number): Stop[] | undefined {
  return trips[t]?.[5];
}

export function destructured(
  trip: Trip,
  timetable: { trips: Trip[] },
  tripStops: (trip: Trip) => Stop[],
): string[] {
  const [serviceId] = trip;
  const numbers: string[] = [serviceId];
  for (const [, , , , trainNo] of timetable.trips) {
    numbers.push(trainNo);
  }
  return [...numbers, ...tripStops(trip).map(([station]) => String(station))];
}
