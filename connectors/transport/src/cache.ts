import type { Fetch } from "./transitous";

/** How long an answer stays fresh, by path: live times briefly, NS prices five minutes, stop and station names a day. */
function ttl(path: string): number {
  if (path.endsWith("/geocode")) return 86_400;
  if (path.endsWith("/stoptimes")) return 30;
  if (path.endsWith("/stations")) return 86_400;
  if (path.endsWith("/trips")) return 300;
  return 60;
}

/**
 * Fetches through this data centre's cache, so the same question asked again soon (a page reload, two tools in one
 * answer) doesn't reach Transitous twice. Only good answers are kept.
 */
export function cachedFetch(cache: Cache, fetcher: Fetch = (r) => fetch(r)): Fetch {
  return async (request) => {
    const hit = await cache.match(request.url);
    if (hit) return hit;
    const response = await fetcher(request);
    if (!response.ok) return response;
    const kept = new Response(response.body, response);
    kept.headers.set("Cache-Control", `max-age=${ttl(new URL(request.url).pathname)}`);
    await cache.put(request.url, kept.clone());
    return kept;
  };
}
