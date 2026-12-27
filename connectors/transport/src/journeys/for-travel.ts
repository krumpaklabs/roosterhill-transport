import { WorkerEntrypoint } from "cloudflare:workers";
import { isDate } from "@roosterhill/connector/args";
import { clockToday } from "@roosterhill/connector/clock";
import type { WayBy, WaysAsk, WaysDoor, WaysFound, WayThere } from "@roosterhill/connector/ways";
import type { Transitous } from "../services/transitous";
import { kindOf } from "../stations/lines";
import type { Journey, Leg } from "./legs";
import { newPlanner } from "./planner";

/** The ways to a place on a trip, for Travel: two spots and a time come in, and nothing about who asks. */
export class ForTravel extends WorkerEntrypoint<Env> implements WaysDoor {
  ways(ask: WaysAsk) {
    return waysFor(newPlanner(this.env), ask, new Date());
  }
  override fetch() {
    return new Response("Not found", { status: 404 });
  }
}

const DAY_MS = 86_400_000;
/** Timetables further ahead are often not there yet, or not complete. */
const KNOWN_DAYS = 14;
const MOST = 3;
const MOST_POINTS = 300;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** To about ten metres: no one's door, and enough for a route. */
const spot = ({ lat, lon }: WaysAsk["from"]) => `${lat.toFixed(4)},${lon.toFixed(4)}`;
const onEarth = ({ lat, lon }: WaysAsk["from"]) =>
  Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

export async function waysFor(planner: Transitous, ask: WaysAsk, now: Date): Promise<WaysFound | null> {
  const { from, to, when } = ask;
  if (!onEarth(from) || !onEarth(to)) return null;
  const [a, b] = [spot(from), spot(to)];
  try {
    const at = when && (await momentOf(planner, a, b, when, now));
    if (when && !at) return null;
    const found = await planner.ways(a, b, at ? { at: at.at, arriveBy: when.arrive } : { at: now });
    const goes = found.journeys.filter((j) => !j.legs.some((l) => l.cancelled));
    // With the time to be there by, the last to leave is the best one.
    if (when?.arrive) goes.sort((x, y) => Date.parse(y.start) - Date.parse(x.start));
    const ways = once([...(found.walk ? [found.walk] : []), ...goes].map((j) => wayOf(j)));
    return {
      ways: ways.sort((x, y) => x.minutes - y.minutes).slice(0, MOST),
      ...(at?.usual ? { usual: true } : {}),
    };
  } catch (e) {
    console.warn(`transport: no ways for a trip: ${e instanceof Error ? e.name : "no answer"}`);
    return null;
  }
}

/** That day and time there; a day too far ahead becomes the same day of the coming week. */
async function momentOf(
  planner: Transitous,
  from: string,
  to: string,
  { day, time, arrive }: NonNullable<WaysAsk["when"]>,
  now: Date,
) {
  if (!isDate(day) || !TIME.test(time)) return undefined;
  const [place, other] = arrive ? [to, from] : [from, to];
  const tz = (await planner.timeZone(place)) ?? (await planner.timeZone(other));
  if (!tz) return undefined;
  let noon = new Date(`${day}T12:00:00Z`);
  const far = Math.floor((noon.getTime() - now.getTime()) / DAY_MS);
  const usual = far > KNOWN_DAYS;
  if (usual) noon = new Date(noon.getTime() - Math.ceil((far - 7) / 7) * 7 * DAY_MS);
  return { at: clockToday(time, tz, noon), usual };
}

const BY: Record<string, WayBy> = {
  Train: "train",
  Metro: "metro",
  Tram: "tram",
  Ferry: "ferry",
};
const byOf = (l: Leg): WayBy => (l.mode === "WALK" ? "walk" : (BY[kindOf(l.mode)] ?? "bus"));

function wayOf(j: Journey): WayThere {
  const rides = j.legs.filter((l) => l.mode !== "WALK");
  const longest = [...rides].sort((a, b) => b.minutes - a.minutes)[0];
  const tz = j.legs.find((l) => l.from.tz)?.from.tz;
  const clock = (iso: string) =>
    new Date(iso).toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      ...(tz ? { timeZone: tz } : {}),
    });
  const [lead] = j.legs;
  return {
    by: longest ? byOf(longest) : "walk",
    rides: rides.map((l) => ({ by: byOf(l), ...(l.line ? { line: l.line.slice(0, 20) } : {}) })),
    minutes: j.minutes,
    leaves: clock(j.start),
    arrives: clock(j.end),
    first: rides.length && lead?.mode === "WALK" ? lead.minutes : 0,
    path: thinned(j.legs.flatMap(pointsOf)),
  };
}

/** The same rides an hour apart are one way to go: the first of them stays. */
function once(ways: WayThere[]): WayThere[] {
  const seen = new Set<string>();
  return ways.filter((w) => {
    const key = JSON.stringify(w.rides);
    return !seen.has(key) && seen.add(key);
  });
}

function pointsOf(l: Leg): [number, number][] {
  const drawn = l.shape ? pointsIn(l.shape) : [];
  if (drawn.length) return drawn;
  return [l.from, l.to].flatMap(({ lat, lon }): [number, number][] =>
    lat === undefined || lon === undefined ? [] : [[lon, lat]],
  );
}

/** Google's polyline code, at six decimals: each number is how far on from the one before. */
export function pointsIn(code: string): [number, number][] {
  const points: [number, number][] = [];
  let [i, lat, lon] = [0, 0, 0];
  const next = () => {
    let [value, shift, part] = [0, 0, 0x20];
    while (part >= 0x20 && i < code.length) {
      part = code.charCodeAt(i++) - 63;
      value += (part & 0x1f) * 2 ** shift;
      shift += 5;
    }
    return value % 2 ? -(value + 1) / 2 : value / 2;
  };
  while (i < code.length) {
    lat += next();
    lon += next();
    points.push([lon / 1e6, lat / 1e6]);
  }
  return points;
}

function thinned(points: [number, number][]): [number, number][] {
  const step = Math.ceil(points.length / MOST_POINTS);
  return step > 1 ? points.filter((_, i) => i % step === 0 || i === points.length - 1) : points;
}
