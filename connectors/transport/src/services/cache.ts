import type { Holds } from "@roosterhill/connector/lasting";

/** NS changes its prices once a year. */
const PRICES = 86_400;

/** How long an answer stays fresh, by path: live times briefly, NS prices a day, stops, stations and the map a day or more. */
export function freshFor({ pathname, searchParams }: URL): number {
  if (pathname.endsWith("/geocode")) return 86_400;
  if (pathname.endsWith("/map/stops")) return 86_400;
  if (pathname.endsWith("/stations")) return 86_400;
  // OpenFreeMap: where its tiles of today are, and a tile, whose address changes with the map.
  if (pathname === "/planet") return 86_400;
  if (pathname.endsWith(".pbf")) return 604_800;
  if (pathname.endsWith("/v3/trips")) return PRICES;
  // Asked only for the clock of a place (Transitous.timeZone).
  if (searchParams.get("n") === "1" && (searchParams.has("center") || !searchParams.has("radius")))
    return 86_400;
  // From a moment a minute gone or more: a kept stop's, asked for while a journey is followed (load.ts).
  if (Date.parse(searchParams.get("time") ?? "") <= Date.now() - 60_000) return 300;
  if (pathname.endsWith("/stoptimes")) return 30;
  return 60;
}

/**
 * What may go in the store everyone shares (ADR 0032): what leaves from a stop, a vehicle's run, and NS's stations and
 * prices. Never a journey, nor what was typed or where somebody is.
 */
export const isShared = ({ pathname, searchParams }: URL) =>
  pathname.endsWith("/stations") ||
  pathname.endsWith("/v3/trips") ||
  pathname.endsWith("/trip") ||
  (pathname.endsWith("/stoptimes") && searchParams.has("stopId"));

const DAY = 86_400;
/** The same, and how long the last answer may still show while its source is down: departures only go an hour ahead. */
export function holdsFor(url: URL): Holds {
  const fresh = freshFor(url);
  if (url.pathname.endsWith("/stations") || url.pathname.endsWith("/v3/trips"))
    return { fresh, old: 30 * DAY };
  // A run says where a vehicle is now, the first one to leave is soon gone, and nobody asks for a set moment again.
  const first = url.searchParams.get("n") === "1" && url.searchParams.has("radius");
  if (url.pathname.endsWith("/trip") || url.searchParams.has("time") || first) return { fresh };
  return { fresh, old: 3_600 };
}
