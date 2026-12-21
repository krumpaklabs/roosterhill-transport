// Transitous (https://transitous.org): a free, community-run journey planner over open timetables and live data,
// running MOTIS 2. Its rules (https://transitous.org/api/): open-source, non-commercial use, a User-Agent that names
// the app and a contact, a visible link to https://transitous.org/sources/, and a word with them before more than
// 720 journey plans a day. This file only reads; it never sends anything about the Person but the places asked for.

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

/** One vehicle leaving a stop. Times are ISO; `delayMin` is set only when the time is live. */
export type Departure = {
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

  /** Stops matching what the Person typed, best first; only stops, and only in `country` when given (ISO code). */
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
    return (
      (raw as Raw[])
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
          return { id, name, lat, lon, country: s(m.country)?.toUpperCase(), area, modes };
        })
        // Transitous can send the same stop many times over (Leidseplein ten times): each id once.
        .filter((m, i, all): m is Stop => m !== null && all.findIndex((o) => o?.id === m.id) === i)
        .filter((m) => !country || !m.country || m.country === country)
    );
  }

  /** The next departures from a stop, soonest first. */
  async departures(
    stopId: string,
    count = 8,
    at?: Date,
  ): Promise<{ stop: string; tz?: string | undefined; departures: Departure[] }> {
    const raw = (await this.get("/api/v6/stoptimes", {
      stopId,
      n: String(count),
      time: at?.toISOString(),
    })) as Raw;
    if (!raw || !Array.isArray(raw.stopTimes))
      throw new TransitousError("The journey planner sent no departures.");
    const place = (raw.place ?? {}) as Raw;
    const departures = (raw.stopTimes as Raw[]).map((t): Departure => {
      const p = (t.place ?? {}) as Raw;
      const time = s(p.departure) ?? s(p.arrival) ?? "";
      const scheduled = s(p.scheduledDeparture) ?? s(p.scheduledArrival) ?? time;
      const live = t.realTime === true;
      return {
        line: s(t.displayName) ?? s(t.routeShortName) ?? s(t.tripShortName) ?? s(t.routeLongName) ?? "",
        mode: s(t.mode) ?? "TRANSIT",
        headsign: s(t.headsign) ?? s(t.tripTo && (t.tripTo as Raw).name) ?? "",
        time,
        scheduled,
        live,
        delayMin: live ? minutesBetween(scheduled, time) : undefined,
        track: s(p.track) ?? s(p.scheduledTrack),
        quay: s(p.stopId),
        color: color(t.routeColor),
        textColor: color(t.routeTextColor),
        agency: s(t.agencyName),
        cancelled: t.cancelled === true || t.tripCancelled === true,
        tripId: s(t.tripId),
      };
    });
    return { stop: s(place.name) ?? stopId, tz: s(place.tz), departures };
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

function toLeg(l: Raw): Leg {
  const from = (l.from ?? {}) as Raw;
  const to = (l.to ?? {}) as Raw;
  const mode = s(l.mode) ?? "WALK";
  const live = l.realTime === true;
  const stops = (Array.isArray(l.intermediateStops) ? (l.intermediateStops as Raw[]) : []).map((p) => ({
    name: s(p.name) ?? "",
    time: s(p.departure) ?? s(p.arrival) ?? "",
  }));
  const alerts = (Array.isArray(l.alerts) ? (l.alerts as Raw[]) : [])
    .map((a) => s(a.headerText))
    .filter((a): a is string => a !== undefined);
  return {
    mode,
    line: mode === "WALK" ? undefined : (s(l.displayName) ?? s(l.routeShortName) ?? s(l.tripShortName)),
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
