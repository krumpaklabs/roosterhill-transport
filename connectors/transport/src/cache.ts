/** How long an answer stays fresh, by path: live times briefly, NS prices five minutes, stops, stations and the map a day or more. */
export function freshFor({ pathname, searchParams }: URL): number {
  if (pathname.endsWith("/geocode")) return 86_400;
  if (pathname.endsWith("/map/stops")) return 86_400;
  if (pathname.endsWith("/stations")) return 86_400;
  // OpenFreeMap: where its tiles of today are, and a tile, whose address changes with the map.
  if (pathname === "/planet") return 86_400;
  if (pathname.endsWith(".pbf")) return 604_800;
  if (pathname.endsWith("/trips")) return 300;
  // Asked only for the clock of a place (Transitous.timeZone).
  if (searchParams.get("n") === "1" && (searchParams.has("center") || !searchParams.has("radius")))
    return 86_400;
  // From a moment a minute gone or more: a kept stop's or route's, asked for while a journey is followed (load.ts).
  if (Date.parse(searchParams.get("time") ?? "") <= Date.now() - 60_000) return 300;
  if (pathname.endsWith("/stoptimes")) return 30;
  return 60;
}
