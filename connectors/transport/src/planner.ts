import { cachedFetch } from "@roosterhill/connector/cached";
import { outside } from "@roosterhill/connector/outside";
import { freshFor } from "./cache";
import { TILES } from "./look/streets";
import { Transitous } from "./transitous";

/** Streets for a chat card's map (look/streets.ts). A card doesn't wait long for them. */
export const streets = () => cachedFetch(caches.default, outside([TILES], undefined, { ms: 3000 }), freshFor);

/** Transitous as the pages, the tools and a followed journey's notifications ask it: through this data centre's cache. */
export const newPlanner = () =>
  new Transitous(cachedFetch(caches.default, outside(["api.transitous.org"]), freshFor));
