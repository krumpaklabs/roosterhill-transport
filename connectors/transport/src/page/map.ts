// From and To on the map (board TransportMap): what was planned last, its journey in the lines' colours, and the part
// of the world the map opens on.
import type { MapStop, PlanMapBlock } from "@roosterhill/connector";
import { COUNTRIES } from "../countries";
import type { PageData } from "../data";
import { followed } from "../follow/follow";
import { type Journey, type Leg, type Spot, spotOf } from "../journeys/legs";
import { lineColour } from "../stations/lines";
import { CLOSE, LEAST_ZOOM, type MapStation } from "../stations/map-stations";
import { sameStation } from "../stations/same-station";
import { shortName } from "../words";

/** Where a country's map opens when the Person has no stop there yet: its busiest city. */
const CITIES: Record<string, [lat: number, lon: number]> = {
  AL: [41.328, 19.819],
  AT: [48.208, 16.372],
  BA: [43.856, 18.413],
  BE: [50.846, 4.352],
  BG: [42.698, 23.322],
  CA: [43.653, -79.383],
  CH: [47.377, 8.541],
  CZ: [50.083, 14.435],
  DE: [52.52, 13.405],
  DK: [55.676, 12.568],
  EE: [59.437, 24.754],
  ES: [40.417, -3.704],
  FI: [60.17, 24.938],
  FR: [48.857, 2.352],
  GB: [51.507, -0.128],
  GR: [37.984, 23.728],
  HR: [45.815, 15.982],
  HU: [47.498, 19.04],
  IE: [53.35, -6.26],
  IT: [41.903, 12.496],
  LT: [54.687, 25.28],
  LU: [49.611, 6.132],
  LV: [56.95, 24.105],
  ME: [42.441, 19.263],
  MK: [41.997, 21.428],
  NL: [52.373, 4.893],
  NO: [59.913, 10.752],
  PL: [52.23, 21.011],
  PT: [38.722, -9.139],
  RO: [44.427, 26.103],
  RS: [44.813, 20.461],
  SE: [59.329, 18.069],
  SI: [46.051, 14.505],
  SK: [48.149, 17.107],
  TR: [41.008, 28.978],
  US: [40.713, -74.006],
  XK: [42.663, 21.165],
};

const CITY_ZOOM = 12.5;
/** All of Europe, when no country is chosen. */
const EUROPE = { lat: 50, lon: 11, zoom: 3.5 };

/** The journey drawn: the first one that hasn't left, else the first. */
const shown = (journeys: Journey[], now: Date) =>
  journeys.find((j) => Date.parse(j.start) >= now.getTime() - 60_000) ?? journeys[0];

/** The part of the world the map opens on without a journey: around the first kept stop, else the country's city. */
export function viewOf(country: string | null, kept: Spot | undefined): PlanMapBlock["view"] {
  const city = CITIES[country ?? ""];
  if (kept) return { lat: kept.lat, lon: kept.lon, zoom: CITY_ZOOM };
  return city ? { lat: city[0], lon: city[1], zoom: CITY_ZOOM } : EUROPE;
}

/** A journey's legs over the map, each in its line's colour. */
export const waysOf = (legs: Leg[]) =>
  legs.flatMap((l): PlanMapBlock["ways"] => {
    const line = l.mode === "WALK" ? {} : { line: lineColour(l.mode, l.color, l.textColor, l.line) };
    const [a, b] = [spotOf(l.from), spotOf(l.to)];
    if (l.shape) return [{ shape: l.shape, ...line }];
    // Transitous sends no way for a walk between two platforms.
    return a && b ? [{ between: [a, b] as [Spot, Spot], ...line }] : [];
  });

export function planMap(d: PageData): PlanMapBlock {
  const last = d.plan;
  const journey = d.follow?.journey ?? (last ? shown(last.journeys, d.now) : undefined);
  const legs = journey?.legs ?? [];
  const from = spotOf(legs[0]?.from);
  const to = spotOf(legs.at(-1)?.to);
  const when = last?.when === "leave" || last?.when === "arrive" ? last.when : "0";
  const tz = legs[0]?.from.tz ?? d.soon.find((s) => s.tz)?.tz;
  return {
    kind: "plan-map",
    title: "Plan a journey",
    action: "plan",
    submit: "Go",
    placeholder: "Stop or station",
    suggest: "stops",
    place: COUNTRIES[d.country ?? ""] ?? "",
    from: {
      ...(last ? { value: last.from } : {}),
      ...(last?.fromId ? { valueId: last.fromId } : {}),
      ...(from ? { at: from } : {}),
    },
    to: {
      ...(last ? { value: last.to } : {}),
      ...(last?.toId ? { valueId: last.toId } : {}),
      ...(to ? { at: to } : {}),
    },
    times: [
      { value: "0", label: "Now", on: when === "0" },
      { value: "leave", label: "Leave at", on: when === "leave", clock: true },
      { value: "arrive", label: "Arrive by", on: when === "arrive", clock: true },
    ],
    quick: d.follow
      ? []
      : d.routes.map(({ route: { name, from, to } }) => ({
          label: name,
          fields: { from: from.name, fromId: from.place, to: to.name, toId: to.place, when: "0" },
        })),
    ...(last?.time ? { time: last.time } : {}),
    ...(tz ? { tz } : {}),
    view: viewOf(d.country, d.stops[0]),
    ways: waysOf(legs),
    calls: callsOf(legs),
    ...(d.follow ? { follow: followed(d.follow, d.now, d.notify) } : {}),
  };
}

/** The stops a journey calls at, in order. A change is one station, however many of its stops the journey uses. */
export function callsOf(legs: Leg[]): PlanMapBlock["calls"] {
  const calls = legs
    .filter((l) => l.mode !== "WALK")
    .flatMap((l) => [
      { name: l.from.name, at: spotOf(l.from), change: true },
      ...l.stops.map((x) => ({ name: x.name, at: x.at, change: false })),
      { name: l.to.name, at: spotOf(l.to), change: true },
    ])
    .flatMap((c) => (c.at ? [{ ...c, at: c.at }] : []));
  const once: typeof calls = [];
  for (const c of calls) {
    const same = once.find((o) => sameStation(o, c));
    if (!same) once.push(c);
    else if (c.change) same.change = true;
  }
  return once.map((c) => ({ name: shortName(c.name), at: c.at, ...(c.change ? { change: true } : {}) }));
}

/**
 * The part of the map asked for, rounded out to a grid, so moving it a little asks Transitous nothing new; a finer one
 * from close by, where every stop shows.
 */
const grid = (zoom: number) => (zoom < CLOSE ? 0.05 : 0.02);
const out = (v: number, step: number, round: (x: number) => number) =>
  Number((round(v / step) * step).toFixed(2));

/** The widest part of the map asked for in one go, in degrees. */
const WIDEST = 2;

type Planner = { stationsIn(min: Spot, max: Spot, zoom: number): Promise<MapStation[]> };

/** The stations in a part of the map, as the page's From and To take them. */
export async function stationsIn(planner: Planner, min: Spot, max: Spot, zoom: number): Promise<MapStop[]> {
  const step = grid(zoom);
  const low = { lat: out(min.lat, step, Math.floor), lon: out(min.lon, step, Math.floor) };
  const high = { lat: out(max.lat, step, Math.ceil), lon: out(max.lon, step, Math.ceil) };
  if (zoom < LEAST_ZOOM || !(high.lat - low.lat <= WIDEST) || !(high.lon - low.lon <= WIDEST)) return [];
  const found = await planner.stationsIn(low, high, zoom);
  return found.map((x) => ({ value: x.id, label: shortName(x.name), ...x.at }));
}
