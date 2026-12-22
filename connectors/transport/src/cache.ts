/** How long an answer stays fresh, by path: live times briefly, NS prices five minutes, stops and stations a day. */
export function freshFor({ pathname }: URL): number {
  if (pathname.endsWith("/geocode")) return 86_400;
  if (pathname.endsWith("/map/stops")) return 86_400;
  if (pathname.endsWith("/stoptimes")) return 30;
  if (pathname.endsWith("/stations")) return 86_400;
  if (pathname.endsWith("/trips")) return 300;
  return 60;
}
