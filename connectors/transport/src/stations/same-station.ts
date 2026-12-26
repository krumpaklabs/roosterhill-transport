// Whether two stops in the feeds are parts of one station, by name: "Amsterdam Zuid" (trains), "Amsterdam, Station
// Zuid" (metro and trams) and "Amsterdam, Station Zuid WTC-zijde" (buses) are; "Benjamin Brittenstraat" next to them
// isn't.
import { town } from "../words/written";

/** A name's own words: no accents, no side of the square ("/Nemanjina/", "(H)"), no "station". */
const words = (name: string) =>
  name
    .replace(/\/[^/]*\/?|\([^)]*\)/g, " ")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && w !== "station")
    // Utrecht writes "CS" for its central station.
    .map((w) => (w === "cs" ? "centraal" : w));

/** The words that tell a stop from others in its town; the town itself for its main station ("Haarlem, Station"). */
function key(name: string, towns: Set<string>) {
  const own = town(name);
  const all = words(own ? name.slice(own.length + 1) : name);
  const rest = all.filter((w) => !towns.has(w));
  return new Set(rest.length ? rest : all.length ? all : words(own ?? ""));
}

/** Says of a stop near `station` whether it is part of it; `names` are all the stops found around it. */
export function ownStops(station: string, names: string[]): (name: string) => boolean {
  const towns = new Set([station, ...names].flatMap((n) => words(town(n) ?? "")));
  const mine = key(station, towns);
  const within = (a: Set<string>, b: Set<string>) => a.size > 0 && [...a].every((w) => b.has(w));
  return (name) => {
    if (name === station) return true;
    const other = key(name, towns);
    return within(mine, other) || within(other, mine);
  };
}

/** Metres between two points, near enough for "the station at this spot". */
export function metres(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const k = Math.PI / 180;
  const x = (b.lon - a.lon) * k * Math.cos(((a.lat + b.lat) / 2) * k);
  const y = (b.lat - a.lat) * k;
  return Math.sqrt(x * x + y * y) * 6_371_000;
}

/** How far apart two stops of one big station can be (Station Zuid's trams stop on both its sides). */
const STATION_METRES = 600;

type Stop = { name: string; at: { lat: number; lon: number } };

export const sameStation = (a: Stop, b: Stop) =>
  metres(a.at, b.at) < STATION_METRES && ownStops(a.name, [b.name])(b.name);
