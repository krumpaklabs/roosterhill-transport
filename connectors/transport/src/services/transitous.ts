// Transitous (https://transitous.org): a free, community-run journey planner over open timetables and live data,
// running MOTIS 2. Its rules (https://transitous.org/api/): open-source, non-commercial use, a User-Agent that names
// the app and a contact, a visible link to https://transitous.org/sources/, and a word with them before more than
// 720 journey plans a day. This file only reads; it never sends anything about the Person but the places asked for.

import type { Travel, TravelKind } from "../data";
import {
  called,
  color,
  type Journey,
  type LegStop,
  minutesBetween,
  n,
  type Raw,
  type Spot,
  s,
  spot,
  toJourney,
} from "../journeys/legs";
import { trainLine } from "../stations/lines";
import { type MapStation, stationsOf } from "../stations/map-stations";
import { metres, ownStops } from "../stations/same-station";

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

/** What leaves from a station: its name, the clock it keeps and where it is. */
export type Leaves = {
  stop: string;
  tz?: string | undefined;
  at?: Spot | undefined;
  departures: Departure[];
};

/** A Transitous answer we couldn't use: shown to the Agent as it is, never thrown past a tool. */
export class TransitousError extends Error {}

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
    opts: { country?: string | undefined; near?: Spot | undefined } = {},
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
   * are the same station by name. `from` starts the hour at another moment than now.
   */
  async departures(stopId: string, from?: Date): Promise<Leaves> {
    const around = await this.stopTimes(stopId, STATION_METRES, from);
    const { stop, tz, at } = around;
    const own = ownStops(
      stop,
      around.departures.map((d) => d.stop ?? ""),
    );
    // On a vehicle's way, a name alone isn't enough: every big city has a Centraal.
    const here = (p: LegStop | undefined) =>
      p !== undefined && own(p.name) && (p.name === stop || (at && p.at ? metres(at, p.at) < 1_000 : false));
    const leaves = (d: Calling) => !(d.arrives && here(d.endsAt));
    const near = around.departures.filter((d) => own(d.stop ?? ""));
    // A stop named unlike everything around it (a coach stop): what leaves from that stop alone.
    const all = near.length ? near : (await this.stopTimes(stopId, undefined, from)).departures;
    return {
      stop,
      tz,
      at,
      departures: oncePerTrip(all.filter(leaves)).map(({ endsAt: _, arrives: __, ...d }) => ({
        ...d,
        onward: d.onward
          .filter((p) => !here(p))
          .slice(0, ONWARD)
          .map(({ name, time }) => ({ name, time })),
      })),
    };
  }

  private async stopTimes(stopId: string, radius?: string, from?: Date) {
    const raw = (await this.get("/api/v6/stoptimes", {
      stopId,
      radius,
      time: from && toTheMinute(from),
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

  /** The first to leave from a station, however long that takes: for a stop where nothing leaves in the next hour. */
  async nextDeparture(stopId: string): Promise<Departure | undefined> {
    const raw = (await this.get("/api/v6/stoptimes", { stopId, radius: STATION_METRES, n: "1" })) as Raw;
    const [first] = Array.isArray(raw?.stopTimes) ? (raw.stopTimes as Raw[]) : [];
    if (!first) return undefined;
    const { endsAt: _, arrives: __, onward, ...d } = toDeparture(first);
    return { ...d, onward: onward.map(({ name, time }) => ({ name, time })) };
  }

  /** The clock a stop keeps (Europe/Amsterdam): "leave at 08:00" is eight o'clock there. At a "lat,lon", a stop's near it. */
  async timeZone(place: string): Promise<string | undefined> {
    const at = /^-?[\d.]+,-?[\d.]+$/.test(place);
    const raw = (await this.get("/api/v6/stoptimes", {
      ...(at ? { center: place, radius: "5000" } : { stopId: place }),
      n: "1",
    })) as Raw;
    const [first] = Array.isArray(raw?.stopTimes) ? (raw.stopTimes as Raw[]) : [];
    return s(((raw?.place ?? {}) as Raw).tz) ?? s(((first?.place ?? {}) as Raw).tz);
  }

  /** Stops, addresses and places by name, best first and around `near`: what one can plan from or to. */
  async places(text: string, opts: { country?: string | undefined; near?: Spot | undefined } = {}) {
    const raw = await this.get("/api/v1/geocode", {
      text,
      language: opts.country ? LANGUAGE[opts.country.toUpperCase()] : undefined,
      place: opts.near ? `${opts.near.lat},${opts.near.lon}` : undefined,
    });
    if (!Array.isArray(raw)) throw new TransitousError("The journey planner sent no places.");
    const country = opts.country?.toUpperCase();
    return (raw as Raw[]).flatMap((m): Place[] => {
      const [name, at, of] = [s(m.name), spot(m), s(m.country)?.toUpperCase()];
      if (m.type === "STOP" || !name || !at || (country && of && of !== country)) return [];
      const number = s(m.houseNumber);
      const areas = Array.isArray(m.areas) ? (m.areas as Raw[]) : [];
      const area = s(areas.find((a) => a.default === true)?.name)?.replace(AREA_PREFIX, "");
      return [{ name: number ? `${name} ${number}` : name, at, area }];
    });
  }

  /** The stations between two corners of the map, as many kinds as fit at `zoom` (map-stations.ts). */
  async stationsIn(min: Spot, max: Spot, zoom: number): Promise<MapStation[]> {
    const raw = await this.get("/api/v1/map/stops", {
      min: `${min.lat},${min.lon}`,
      max: `${max.lat},${max.lon}`,
      zoom: String(zoom),
    });
    if (!Array.isArray(raw)) throw new TransitousError("The journey planner sent no stops.");
    return stationsOf(raw as Raw[], zoom, (modes) => modes.some((m) => !BOOKED.has(m)));
  }

  /** Journeys from one place to another, by `lat,lon` or stop id, leaving (or arriving by) a time. */
  async plan(from: string, to: string, opts: PlanOptions = {}): Promise<Journey[]> {
    return (await this.ways(from, to, opts)).journeys;
  }

  /** The same, with what to ask for the ones before and after them (`page`). */
  async ways(
    from: string,
    to: string,
    opts: PlanOptions = {},
  ): Promise<{ journeys: Journey[]; earlier?: string | undefined; later?: string | undefined }> {
    const raw = (await this.get("/api/v6/plan", {
      fromPlace: from,
      toPlace: to,
      time: opts.at && toTheMinute(opts.at),
      arriveBy: opts.arriveBy ? "true" : undefined,
      numItineraries: "5",
      detailedTransfers: "false",
      pageCursor: opts.page,
      ...(opts.travel ? asTravelled(opts.travel) : {}),
    })) as Raw;
    if (!raw || !Array.isArray(raw.itineraries))
      throw new TransitousError("The journey planner sent no journeys.");
    return {
      journeys: (raw.itineraries as Raw[]).map(toJourney),
      earlier: s(raw.previousPageCursor),
      later: s(raw.nextPageCursor),
    };
  }

  /** One vehicle's whole run, first stop to last (a departure's `tripId`), as a journey of one leg. */
  async trip(tripId: string): Promise<Journey> {
    const raw = (await this.get("/api/v6/trip", { tripId })) as Raw;
    if (!raw || !Array.isArray(raw.legs) || raw.legs.length === 0)
      throw new TransitousError("The journey planner sent no trip.");
    return toJourney(raw);
  }
}

/** An address, or a place by its name, that is no stop. */
export type Place = { name: string; at: Spot; area?: string | undefined };

export type PlanOptions = {
  at?: Date | undefined;
  arriveBy?: boolean | undefined;
  /** How the Person travels; without it, as the planner does by itself. */
  travel?: Travel | undefined;
  page?: string | undefined;
};

const MODES: Record<TravelKind, string> = {
  train: "HIGHSPEED_RAIL,LONG_DISTANCE,NIGHT_RAIL,REGIONAL_RAIL,SUBURBAN",
  metro: "SUBWAY,TRAM,FUNICULAR,AERIAL_LIFT",
  bus: "BUS,COACH",
  ferry: "FERRY",
};

/** How the Person travels, in the planner's words: only what they changed, so an answer already kept is used again. */
function asTravelled({ off, walk, changes, extra, stepFree }: Travel): Record<string, string> {
  const kinds = (Object.keys(MODES) as TravelKind[]).filter((k) => !off.includes(k));
  const seconds = String(walk * 60);
  return {
    ...(off.length ? { transitModes: [...kinds.map((k) => MODES[k]), "OTHER"].join(",") } : {}),
    ...(walk === 15 ? {} : { maxPreTransitTime: seconds, maxPostTransitTime: seconds }),
    maxTransfers: String(changes),
    ...(extra ? { additionalTransferTime: String(extra) } : {}),
    ...(stepFree ? { pedestrianProfile: "WHEELCHAIR" } : {}),
  };
}

/**
 * A moment as Transitous is asked for it. To the minute: it answers by the minute, and an address that changes every
 * millisecond is never found in the cache again.
 */
const toTheMinute = (at: Date) => `${at.toISOString().slice(0, 16)}:00.000Z`;

/** A departure with where its vehicle ends, and whether it comes from elsewhere (it doesn't start here). */
type Calling = Omit<Departure, "onward"> & {
  onward: LegStop[];
  endsAt?: LegStop | undefined;
  arrives: boolean;
};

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
