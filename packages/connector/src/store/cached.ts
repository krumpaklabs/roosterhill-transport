import type { Fetch } from "../outside";

/**
 * Fetches through this data centre's cache, so the same question asked again soon (a page reload, two tools in one
 * answer) doesn't reach the source twice. Only good answers are kept, each for as many seconds as `freshFor` says for
 * its address. An answer is kept by its address alone, never with the request's headers (a key), so it must be the
 * same for everyone who asks: nothing about a Person goes through here.
 */
export function cachedFetch(cache: Cache, fetcher: Fetch, freshFor: (url: URL) => number): Fetch {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const hit = await cache.match(url);
    if (hit) return hit;
    const response = await fetcher(input, init);
    if (!response.ok) return response;
    const kept = new Response(response.body, response);
    kept.headers.set("Cache-Control", `max-age=${freshFor(new URL(url))}`);
    await cache.put(url, kept.clone());
    return kept;
  };
}
