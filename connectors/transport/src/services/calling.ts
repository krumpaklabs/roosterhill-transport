// Reading one departure as Transitous sends it.

import { called, color, type LegStop, minutesBetween, type Raw, s } from "../journeys/legs";
import { trainLine } from "../stations/lines";
import type { Departure } from "./transitous";

/** A departure with where its vehicle ends, and whether it comes from elsewhere (it doesn't start here). */
export type Calling = Omit<Departure, "onward"> & {
  onward: LegStop[];
  endsAt?: LegStop | undefined;
  arrives: boolean;
};

export function toDeparture(t: Raw): Calling {
  const p = (t.place ?? {}) as Raw;
  const time = s(p.departure) ?? s(p.arrival) ?? "";
  const scheduled = s(p.scheduledDeparture) ?? s(p.scheduledArrival) ?? time;
  const live = t.realTime === true;
  const agency = s(t.agencyName);
  const endsAt = t.tripTo ? called(t.tripTo as Raw) : undefined;
  return {
    stop: s(p.name),
    line:
      trainLine(
        agency,
        s(t.displayName) ?? s(t.routeShortName) ?? s(t.tripShortName) ?? s(t.routeLongName),
      ) ?? "",
    mode: s(t.mode) ?? "TRANSIT",
    headsign: s(t.headsign) ?? (endsAt?.name || ""),
    time,
    scheduled,
    live,
    delayMin: live ? minutesBetween(scheduled, time) : undefined,
    track: s(p.track) ?? s(p.scheduledTrack),
    quay: s(p.stopId),
    color: color(t.routeColor),
    textColor: color(t.routeTextColor),
    agency,
    cancelled: t.cancelled === true || t.tripCancelled === true,
    tripId: s(t.tripId),
    onward: (Array.isArray(t.nextStops) ? (t.nextStops as Raw[]) : []).map(called),
    endsAt,
    arrives: s(p.arrival) !== undefined,
  };
}

/** What was live a while ago isn't any more: it leaves when the timetable says, as far as anyone knows. */
export const asPlanned = (d: Calling): Calling => ({
  ...d,
  time: d.scheduled,
  live: false,
  delayMin: undefined,
});

/** A tram that calls at both sides of a station leaves once: from the side with a platform, else the first. */
export function oncePerTrip(departures: Calling[]): Calling[] {
  const best = new Map<string, Calling>();
  for (const d of departures) {
    const seen = d.tripId ? best.get(d.tripId) : undefined;
    if (d.tripId && (!seen || (!seen.track && d.track))) best.set(d.tripId, d);
  }
  return departures.filter((d) => !d.tripId || best.get(d.tripId) === d);
}
