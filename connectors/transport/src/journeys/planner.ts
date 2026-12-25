import { cachedFetch } from "@roosterhill/connector/cached";
import { outside } from "@roosterhill/connector/outside";
import { TILES } from "@roosterhill/connector/tiles";
import { freshFor } from "../services/cache";
import { Transitous } from "../services/transitous";

/** Streets for a chat card's map (look/map/streets.ts). A card doesn't wait long for them. */
export const streets = () => cachedFetch(caches.default, outside([TILES], undefined, { ms: 3000 }), freshFor);

/** Transitous as the pages, the tools and a followed journey's notifications ask it: through this data centre's cache. */
export const newPlanner = () =>
  new Transitous(cachedFetch(caches.default, outside(["api.transitous.org"]), freshFor));
