/** How long an answer stays fresh, by path: live times briefly, NS prices five minutes, stops and stations a day. */
export function freshFor({ pathname, searchParams }: URL): number {
  if (pathname.endsWith("/geocode")) return 86_400;
  if (pathname.endsWith("/map/stops")) return 86_400;
  if (pathname.endsWith("/stoptimes")) return 30;
  if (pathname.endsWith("/stations")) return 86_400;
  if (pathname.endsWith("/trips")) return 300;
  // A plan from a moment gone is a kept route's, asked for while a journey is followed (load.ts).
  if (pathname.endsWith("/plan") && Date.parse(searchParams.get("time") ?? "") < Date.now() - 60_000)
    return 300;
  return 60;
}
