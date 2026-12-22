// Transitous (https://transitous.org): a free, community-run journey planner over open timetables and live data,
// running MOTIS 2. Its rules (https://transitous.org/api/): open-source, non-commercial use, a User-Agent that names
// the app and a contact, a visible link to https://transitous.org/sources/, and a word with them before more than
// 720 journey plans a day. This file only reads; it never sends anything about the Person but the places asked for.

import { trainLine } from "./lines";
import { metres, ownStops } from "./same-station";

const BASE = "https://api.transitous.org";

/** Names the app and where to reach its makers, as Transitous asks. */
export const USER_AGENT = "RoosterHill-Transport/0.1 (+https://github.com/krumpaklabs/roosterhill-transport)";

/** Where the data comes from: shown on every page that uses it. */
export const SOURCES_URL = "https://transitous.org/sources/";

export type Fetch = (request: Request) => Promise<Response>;

/** A stop or station, as Transitous names it. */
export type Stop = {
  id: string;
  name: string;
  lat: number;
  lon: number;
  country?: string | undefined;
  area?: string | undefined;
  /** What stops here, in Transitous' words (BUS, TRAM, SUBWAY, REGIONAL_RAIL...). */
  modes?: string[] | undefined;
};

/** Town names as the map has them, without the word for what kind of place it is ("Gradska opština Vračar"). */
const AREA_PREFIX = /^(gradska opština|opština|grad|gemeente|općina)\s+/i;

/** Asks for Latin script where the map's own names are in another one (Serbia writes Cyrillic). */
const LANGUAGE: Record<string, string> = { RS: "sr-Latn" };

/** Rides that need booking or a coach ticket: a stop with nothing else is rarely one to travel from. */
const BOOKED = new Set(["COACH", "ODM", "FLEX", "RIDE_SHARING"]);

/** How far a station reaches from the stop asked for, and how far ahead its departures go. */
const STATION_METRES = "250";
const AHEAD_SECONDS = "3600";
/** At least so many, however quiet the hour (the first trams of the morning). */
const AT_LEAST = "20";
/** The stops after the Person's that a departure keeps. */
const ONWARD = 3;

/** One vehicle leaving a stop. Times are ISO; `delayMin` is set only when the time is live. */
export type Departure = {
  /** The name of the part of the station it leaves from ("Amsterdam, Station Zuid WTC-zijde"). */
  stop?: string | undefined;
  line: string;
  mode: string;
  headsign: string;
  time: string;
  scheduled: string;
  /** True when the time is live from the operator, false when it is the timetable. */
  live: boolean;
  delayMin?: number | undefined;
  track?: string | undefined;
  /** The platform's own stop id: each side of the street, or each platform, is a stop of its own in the feed. */
  quay?: string | undefined;
  color?: string | undefined;
  textColor?: string | undefined;
  agency?: string | undefined;
  cancelled: boolean;
  tripId?: string | undefined;
  /** The next few stops it calls at after this station. */
  onward?: LegStop[] | undefined;
};

export type LegStop = { name: string; time: string };

/** One part of a journey: a walk, or a ride on one line. */
export type Leg = {
  mode: string;
  line?: string | undefined;
  headsign?: string | undefined;
  color?: string | undefined;
  textColor?: string | undefined;
  agency?: string | undefined;
  from: {
    name: string;
    time: string;
    track?: string | undefined;
    tz?: string | undefined;
    lat?: number | undefined;
    lon?: number | undefined;
  };
  to: {
    name: string;
    time: string;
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
  /** What the ride costs from here to the end of its run of trains, where the operator says (NS, in ns.ts). */
  fare?: { cents: number } | undefined;
};

export type Journey = { start: string; end: string; minutes: number; transfers: number; legs: Leg[] };

/** A Transitous answer we couldn't use: shown to the Agent as it is, never thrown past a tool. */
export class TransitousError extends Error {}

type Raw = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" && v !== "" ? v : undefined);
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const color = (v: unknown) =>
  typeof v === "string" && /^[0-9a-f]{6}$/i.test(v) ? `#${v.toLowerCase()}` : undefined;

/** Whole minutes between two ISO times; undefined when either is missing. */
export function minutesBetween(from?: string | undefined, to?: string): number | undefined {
  if (!from || !to) return undefined;
  const a = Date.parse(from);
  const b = Date.parse(to);
  return Number.isNaN(a) || Number.isNaN(b) ? undefined : Math.round((b - a) / 60_000);
}

export class Transitous {
  constructor(private readonly fetcher: Fetch = (r) => fetch(r)) {}

  private async get(path: string, params: Record<string, string | undefined>): Promise<unknown> {
    const url = new URL(path, BASE);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, v);
    const response = await this.fetcher(
      new Request(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } }),
    );
    if (!response.ok) throw new TransitousError(`The journey planner answered ${response.status}.`);
    return response.json();
  }

  /**
   * Stops matching what the Person typed, best first, and only in `country` when given (ISO code). Only stops one can
   * travel from: Transitous also lists stops nothing calls at any more, and coach stops named after a whole city
   * ("Rotterdam"), which look like the city itself. Stops with coaches alone come last.
   */
  async stops(
    text: string,
    opts: { country?: string | undefined; near?: { lat: number; lon: number } | undefined } = {},
  ): Promise<Stop[]> {
    const raw = await this.get("/api/v1/geocode", {
      text,
      type: "STOP",
      language: opts.country ? LANGUAGE[opts.country.toUpperCase()] : undefined,
      place: opts.near ? `${opts.near.lat},${opts.near.lon}` : undefined,
    });
    if (!Array.isArray(raw)) throw new TransitousError("The journey planner sent no stops.");
    const country = opts.country?.toUpperCase();
    const found = (raw as Raw[])
      .map((m): Stop | null => {
        const id = s(m.id);
        const name = s(m.name);
        const lat = n(m.lat);
        const lon = n(m.lon);
        if (!id || !name || lat === undefined || lon === undefined) return null;
        const areas = Array.isArray(m.areas) ? (m.areas as Raw[]) : [];
        // The town: the area Transitous marks as the default, else the most local one up to a municipality.
        const town =
          areas.find((a) => a.default === true) ??
          areas
            .filter((a) => (n(a.adminLevel) ?? 99) <= 8)
            .sort((a, b) => (n(b.adminLevel) ?? 0) - (n(a.adminLevel) ?? 0))[0];
        const area = s(town?.name)?.replace(AREA_PREFIX, "");
        const modes = Array.isArray(m.modes)
          ? m.modes.filter((x): x is string => typeof x === "string")
          : undefined;
        if (modes?.length === 0) return null;
        const booked = modes?.every((x) => BOOKED.has(x)) ?? false;
        if (booked && areas.some((a) => s(a.name)?.toLowerCase() === name.toLowerCase())) return null;
        return { id, name, lat, lon, country: s(m.country)?.toUpperCase(), area, modes };
      })
      // Transitous can send the same stop many times over (Leidseplein ten times): each id once.
      .filter((m, i, all): m is Stop => m !== null && all.findIndex((o) => o?.id === m.id) === i)
      .filter((m) => !country || !m.country || m.country === country);
    const coachOnly = (m: Stop) => m.modes?.every((x) => BOOKED.has(x)) ?? false;
    return [...found.filter((m) => !coachOnly(m)), ...found.filter(coachOnly)];
  }

  /**
   * Everything that leaves from a station in the next hour, soonest first. A big station is many stops in the feeds
   * (its trains, metro, trams and buses each have their own), so this asks around the stop and keeps the ones that
   * are the same station by name.
   */
  async departures(
    stopId: string,
  ): Promise<{ stop: string; tz?: string | undefined; departures: Departure[] }> {
    const around = await this.stopTimes(stopId, STATION_METRES);
    const { stop, tz, at } = around;
    const own = ownStops(
      stop,
      around.departures.map((d) => d.stop ?? ""),
    );
    // On a vehicle's way, a name alone isn't enough: every big city has a Centraal.
    const here = (p: Called | undefined) =>
      p !== undefined && own(p.name) && (p.name === stop || (at && p.at ? metres(at, p.at) < 1_000 : false));
    const leaves = (d: Calling) => !(d.arrives && here(d.endsAt));
    const near = around.departures.filter((d) => own(d.stop ?? ""));
    // A stop named unlike everything around it (a coach stop): what leaves from that stop alone.
    const from = (near.length ? near : (await this.stopTimes(stopId)).departures).filter(leaves);
    return {
      stop,
      tz,
      departures: oncePerTrip(from).map(({ endsAt: _, arrives: __, ...d }) => ({
        ...d,
        onward: d.onward
          .filter((p) => !here(p))
          .slice(0, ONWARD)
          .map(({ name, time }) => ({ name, time })),
      })),
    };
  }

  private async stopTimes(stopId: string, radius?: string) {
    const raw = (await this.get("/api/v6/stoptimes", {
      stopId,
      radius,
      window: AHEAD_SECONDS,
      n: AT_LEAST,
      // Each one's stops from here on, so a direction's next stop takes no question of its own.
      fetchStops: "true",
    })) as Raw;
    if (!raw || !Array.isArray(raw.stopTimes))
      throw new TransitousError("The journey planner sent no departures.");
    const place = (raw.place ?? {}) as Raw;
    return {
      stop: s(place.name) ?? stopId,
      tz: s(place.tz),
      at: spot(place),
      departures: (raw.stopTimes as Raw[]).map(toDeparture),
    };
  }

  /** Journeys from one place to another, by `lat,lon` or stop id, leaving (or arriving by) a time. */
  async plan(
    from: string,
    to: string,
    opts: { at?: Date | undefined; arriveBy?: boolean | undefined } = {},
  ): Promise<Journey[]> {
    const raw = (await this.get("/api/v6/plan", {
      fromPlace: from,
      toPlace: to,
      // To the minute: the planner answers by the minute, and an address that changes every millisecond is never
      // found in the cache again.
      time: opts.at ? `${opts.at.toISOString().slice(0, 16)}:00.000Z` : undefined,
      arriveBy: opts.arriveBy ? "true" : undefined,
      numItineraries: "5",
      detailedTransfers: "false",
    })) as Raw;
    if (!raw || !Array.isArray(raw.itineraries))
      throw new TransitousError("The journey planner sent no journeys.");
    return (raw.itineraries as Raw[]).map(toJourney);
  }

  /** One vehicle's whole run, first stop to last (a departure's `tripId`), as a journey of one leg. */
  async trip(tripId: string): Promise<Journey> {
    const raw = (await this.get("/api/v6/trip", { tripId })) as Raw;
    if (!raw || !Array.isArray(raw.legs) || raw.legs.length === 0)
      throw new TransitousError("The journey planner sent no trip.");
    return toJourney(raw);
  }
}

/** A departure with where its vehicle ends, and whether it comes from elsewhere (it doesn't start here). */
type Calling = Omit<Departure, "onward"> & {
  onward: Called[];
  endsAt?: Called | undefined;
  arrives: boolean;
};

/** A stop on a vehicle's way, and where it is. */
type Called = LegStop & { at?: { lat: number; lon: number } | undefined };

const spot = (p: Raw) => {
  const lat = n(p.lat);
  const lon = n(p.lon);
  return lat === undefined || lon === undefined ? undefined : { lat, lon };
};
const called = (p: Raw): Called => ({
  name: s(p.name) ?? "",
  time: s(p.departure) ?? s(p.arrival) ?? "",
  at: spot(p),
});

function toDeparture(t: Raw): Calling {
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

/** A tram that calls at both sides of a station leaves once: from the side with a platform, else the first. */
function oncePerTrip(departures: Calling[]): Calling[] {
  const best = new Map<string, Calling>();
  for (const d of departures) {
    const seen = d.tripId ? best.get(d.tripId) : undefined;
    if (d.tripId && (!seen || (!seen.track && d.track))) best.set(d.tripId, d);
  }
  return departures.filter((d) => !d.tripId || best.get(d.tripId) === d);
}

function toJourney(it: Raw): Journey {
  const legs = (Array.isArray(it.legs) ? (it.legs as Raw[]) : []).map(toLeg);
  return {
    start: s(it.startTime) ?? "",
    end: s(it.endTime) ?? "",
    minutes: Math.round((n(it.duration) ?? 0) / 60),
    transfers: n(it.transfers) ?? 0,
    legs,
  };
}

const legStops = (stops: unknown): LegStop[] =>
  (Array.isArray(stops) ? (stops as Raw[]) : []).map((p) => ({
    name: s(p.name) ?? "",
    time: s(p.departure) ?? s(p.arrival) ?? "",
  }));

function toLeg(l: Raw): Leg {
  const from = (l.from ?? {}) as Raw;
  const to = (l.to ?? {}) as Raw;
  const mode = s(l.mode) ?? "WALK";
  const live = l.realTime === true;
  const stops = legStops(l.intermediateStops);
  const alerts = (Array.isArray(l.alerts) ? (l.alerts as Raw[]) : [])
    .map((a) => s(a.headerText))
    .filter((a): a is string => a !== undefined);
  return {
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
      name: s(from.name) ?? "",
      time: s(l.startTime) ?? "",
      track: s(from.track) ?? s(from.scheduledTrack),
      tz: s(from.tz),
      lat: n(from.lat),
      lon: n(from.lon),
    },
    to: {
      name: s(to.name) ?? "",
      time: s(l.endTime) ?? "",
      track: s(to.track) ?? s(to.scheduledTrack),
      lat: n(to.lat),
      lon: n(to.lon),
    },
    stops,
    minutes: Math.round((n(l.duration) ?? 0) / 60),
    live,
    meters: n(l.distance) === undefined ? undefined : Math.round(n(l.distance) as number),
    delayMin: live ? minutesBetween(s(l.scheduledStartTime), s(l.startTime)) : undefined,
    cancelled: l.cancelled === true,
    alerts,
  };
}
