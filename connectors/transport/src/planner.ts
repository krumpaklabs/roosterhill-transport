import { cachedFetch } from "@roosterhill/connector/cached";
import { outside } from "@roosterhill/connector/outside";
import { freshFor } from "./cache";
import { Transitous } from "./transitous";

/** Transitous as the pages, the tools and a followed journey's notifications ask it: through this data centre's cache. */
export const newPlanner = () =>
  new Transitous(cachedFetch(caches.default, outside(["api.transitous.org"]), freshFor));
