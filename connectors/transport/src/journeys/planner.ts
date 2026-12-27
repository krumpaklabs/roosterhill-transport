import { answersOf } from "@roosterhill/connector/answers";
import { cachedFetch } from "@roosterhill/connector/cached";
import { lastingFetch } from "@roosterhill/connector/lasting";
import { type Fetch, outside } from "@roosterhill/connector/outside";
import { TILES } from "@roosterhill/connector/tiles";
import { freshFor, holdsFor, isShared } from "../services/cache";
import { NsPrices } from "../services/ns";
import { Transitous } from "../services/transitous";

/** Streets for a chat card's map (look/map/streets.ts). A card doesn't wait long for them. */
export const streets = () => cachedFetch(caches.default, outside([TILES], undefined, { ms: 3000 }), freshFor);

/** A source with its last good answers kept; what says something of a Person only goes through this data centre's cache. */
function kept(env: Env, host: string): Fetch {
  // A page waits for these; a journey may take longer to work out.
  const soon = outside([host], undefined, { ms: 5_000 });
  const lasting = lastingFetch({ answers: answersOf(env), fetcher: soon, holds: holdsFor });
  const cached = cachedFetch(caches.default, outside([host]), freshFor);
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    return (isShared(url) ? lasting : cached)(input, init);
  };
}

/** Transitous as the pages, the tools and a followed journey's notifications ask it. */
export const newPlanner = (env: Env) => new Transitous(kept(env, "api.transitous.org"));

/** NS train prices, when the deploy gave this Worker an NS key; without one, journeys show no prices. */
export const nsPrices = (env: Env) =>
  env.NS_API_KEY ? new NsPrices(env.NS_API_KEY, kept(env, "gateway.apiportal.ns.nl")) : undefined;
