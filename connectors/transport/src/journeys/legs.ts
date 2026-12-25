// One journey as Transitous answers it, and as the rest of the Connector uses it: its legs, their stops and their way
// over the map.
import { trainLine } from "../stations/lines";

/** A place on the map. */
export type Spot = { lat: number; lon: number };

export const spotOf = (
  p: { lat?: number | undefined; lon?: number | undefined } | undefined,
): Spot | undefined => (p?.lat === undefined || p.lon === undefined ? undefined : { lat: p.lat, lon: p.lon });

export type LegStop = {
  name: string;
  time: string;
  at?: Spot | undefined;
  /** The stop's own id, and the platform and arrival there, to find it again in the vehicle's whole run. */
  id?: string | undefined;
  track?: string | undefined;
  arrives?: string | undefined;
};

/** One part of a journey: a walk, or a ride on one line. */
export type Leg = {
  /** The vehicle's run, to ask for its times again (`Transitous.trip`). */
  tripId?: string | undefined;
  mode: string;
  line?: string | undefined;
  headsign?: string | undefined;
  color?: string | undefined;
  textColor?: string | undefined;
  agency?: string | undefined;
  from: {
    id?: string | undefined;
    name: string;
    time: string;
    track?: string | undefined;
    tz?: string | undefined;
    lat?: number | undefined;
    lon?: number | undefined;
  };
  to: {
    id?: string | undefined;
    name: string;
    time: string;
    /** When the timetable has it there. */
    due?: string | undefined;
    track?: string | undefined;
    lat?: number | undefined;
    lon?: number | undefined;
  };
  stops: LegStop[];
  minutes: number;
  meters?: number | undefined;
  live: boolean;
  delayMin?: number | undefined;
  cancelled: boolean;
  alerts: string[];
  /** The same notices with all the operator says of them. */
  notes?: Note[] | undefined;
  /** Its way over the map: a line of points in Google's polyline code, at six decimals. */
  shape?: string | undefined;
  /** What the ride costs from here to the end of its run of trains, where the operator says (NS, in ns.ts). */
  fare?: { cents: number } | undefined;
};

/** An operator's notice: what goes on, more about it, and when. */
export type Note = {
  title: string;
  text?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
};

export type Journey = { start: string; end: string; minutes: number; transfers: number; legs: Leg[] };

export type Raw = Record<string, unknown>;
export const s = (v: unknown) => (typeof v === "string" && v !== "" ? v : undefined);
export const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
export const color = (v: unknown) =>
  typeof v === "string" && /^[0-9a-f]{6}$/i.test(v) ? `#${v.toLowerCase()}` : undefined;

/** Whole minutes between two ISO times; undefined when either is missing. */
export function minutesBetween(from?: string | undefined, to?: string): number | undefined {
  if (!from || !to) return undefined;
  const a = Date.parse(from);
  const b = Date.parse(to);
  return Number.isNaN(a) || Number.isNaN(b) ? undefined : Math.round((b - a) / 60_000);
}

export function toJourney(it: Raw): Journey {
  const legs = (Array.isArray(it.legs) ? (it.legs as Raw[]) : []).map(toLeg);
  return {
    start: s(it.startTime) ?? "",
    end: s(it.endTime) ?? "",
    minutes: Math.round((n(it.duration) ?? 0) / 60),
    transfers: n(it.transfers) ?? 0,
    legs,
  };
}

export const spot = (p: Raw): Spot | undefined => {
  const lat = n(p.lat);
  const lon = n(p.lon);
  return lat === undefined || lon === undefined ? undefined : { lat, lon };
};

/** A stop on a vehicle's way: when it is there, and where it is. */
export const called = (p: Raw): LegStop => ({
  name: s(p.name) ?? "",
  time: s(p.departure) ?? s(p.arrival) ?? "",
  at: spot(p),
  id: s(p.stopId),
  track: s(p.track) ?? s(p.scheduledTrack),
  arrives: s(p.arrival),
});

function toLeg(l: Raw): Leg {
  const from = (l.from ?? {}) as Raw;
  const to = (l.to ?? {}) as Raw;
  const mode = s(l.mode) ?? "WALK";
  const live = l.realTime === true;
  const stops = (Array.isArray(l.intermediateStops) ? (l.intermediateStops as Raw[]) : []).map(called);
  const way = (l.legGeometry ?? {}) as Raw;
  const notes = (Array.isArray(l.alerts) ? (l.alerts as Raw[]) : []).flatMap((a): Note[] => {
    const title = s(a.headerText);
    const when = (Array.isArray(a.impactPeriod) ? (a.impactPeriod as Raw[])[0] : undefined) ?? {};
    return title ? [{ title, text: s(a.descriptionText), from: s(when.start), to: s(when.end) }] : [];
  });
  return {
    tripId: s(l.tripId),
    mode,
    line:
      mode === "WALK"
        ? undefined
        : trainLine(s(l.agencyName), s(l.displayName) ?? s(l.routeShortName) ?? s(l.tripShortName)),
    headsign: s(l.headsign),
    color: color(l.routeColor),
    textColor: color(l.routeTextColor),
    agency: s(l.agencyName),
    from: {
      id: s(from.stopId),
      name: s(from.name) ?? "",
      time: s(l.startTime) ?? "",
      track: s(from.track) ?? s(from.scheduledTrack),
      tz: s(from.tz),
      lat: n(from.lat),
      lon: n(from.lon),
    },
    to: {
      id: s(to.stopId),
      name: s(to.name) ?? "",
      time: s(l.endTime) ?? "",
      due: s(l.scheduledEndTime),
      track: s(to.track) ?? s(to.scheduledTrack),
      lat: n(to.lat),
      lon: n(to.lon),
    },
    stops,
    // Transitous' newer answers use six decimals; one that says otherwise isn't drawn.
    shape: way.precision === 6 ? s(way.points) : undefined,
    minutes: Math.round((n(l.duration) ?? 0) / 60),
    live,
    meters: n(l.distance) === undefined ? undefined : Math.round(n(l.distance) as number),
    delayMin: live ? minutesBetween(s(l.scheduledStartTime), s(l.startTime)) : undefined,
    cancelled: l.cancelled === true,
    alerts: notes.map((a) => a.title),
    ...(notes.length ? { notes } : {}),
  };
}

/** Tells one of a plan's journeys from the others, and from those of another plan. */
export const journeyKey = (j: Journey, i: number) => `${j.start}/${j.end}/${i}`;
