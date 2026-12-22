// Gathers what the Transport page shows. Departures and plans come from Transitous through the cache, so a page drawn
// again within a minute asks Transitous nothing new.
import type { Suggestion } from "@roosterhill/connector";
import type { Following, Found, LastPlan, PageData, RouteNow, Soon } from "./data";
import { liveJourney, over } from "./follow";
import type { Journey } from "./legs";
import { nextOnes } from "./next-one";
import type { NsPrices } from "./ns";
import { linesOf } from "./station";
import type { TransportStore } from "./store";
import type { Stop, Transitous } from "./transitous";
import { shortName, stopDetail } from "./words";

type Store = DurableObjectStub<TransportStore>;

/** Stops and routes asked about per page: enough for a day's travel, few enough to stay a light Transitous user. */
export const MAX_STOPS = 4;
const MAX_ROUTES = 5;
/**
 * Vehicles whose whole run is looked up per page, the soonest ones, to say where each is now: one question each. None
 * while a journey is followed, when the page is drawn every minute and the Person is on their way.
 */
const MAX_TRIPS = 12;
const MAX_SUGGEST = 8;
const MINUTE = 60_000;
const FIVE_MINUTES = 5 * MINUTE;

export const parse = <T>(json: string | null): T | null => (json === null ? null : (JSON.parse(json) as T));

/**
 * Whether something kept shows in the country chosen. One kept before its country was goes by its stop id
 * ("rs-Beograd_20199"), but only when that names another country the Person uses: a Dutch station can have a German id.
 */
export function inCountry(
  kept: { country?: string | undefined; id: string },
  country: string | null,
  recent: string[],
): boolean {
  if (!country) return true;
  if (kept.country) return kept.country === country;
  const named = /^([a-z]{2})-/.exec(kept.id)?.[1]?.toUpperCase();
  return named === undefined || named === country || !recent.includes(named);
}

/**
 * Stops for From and To as the Person types: their own stops that match first, then every stop Transitous knows in
 * their country. Each one's value is its stop id, so the plan doesn't have to guess which "Centraal" was meant.
 */
export async function suggestStops(store: Store, planner: Transitous, q: string): Promise<Suggestion[]> {
  const text = q.trim().toLowerCase();
  if (text.length < 2) return [];
  const [all, country, recent] = await Promise.all([store.stops(), store.country(), store.recentCountries()]);
  const kept = all.filter((s) => inCountry(s, country, recent));
  const mine = kept
    .filter((s) => s.name.toLowerCase().includes(text))
    .map(
      (s): Suggestion => ({
        value: s.id,
        label: shortName(s.name),
        detail: "Your stop",
        at: { lat: s.lat, lon: s.lon },
      }),
    );
  const found = await planner.stops(q.trim(), { country: country ?? undefined }).catch(() => [] as Stop[]);
  const seen = new Set([...kept.map((s) => s.id), ...mine.map((s) => s.label)]);
  const more: Suggestion[] = [];
  for (const s of found) {
    const label = shortName(s.name);
    const detail = stopDetail(s);
    const key = `${label}|${detail ?? ""}`;
    if (seen.has(s.id) || seen.has(key)) continue;
    seen.add(key);
    more.push({ value: s.id, label, ...(detail ? { detail } : {}), at: { lat: s.lat, lon: s.lon } });
  }
  return [...mine, ...more].slice(0, MAX_SUGGEST);
}

export async function loadPage(
  store: Store,
  planner: Transitous,
  now = new Date(),
  prices?: NsPrices,
): Promise<PageData> {
  const [country, recent, allStops, allRoutes, found, plan, following] = await Promise.all([
    store.country(),
    store.recentCountries(),
    store.stops(),
    store.routes(),
    store.memo("found").then((v) => parse<Found>(v)),
    store.memo("plan").then((v) => parse<LastPlan>(v)),
    store.memo("follow").then((v) => parse<Following>(v)),
  ]);
  const stops = allStops.filter((s) => inCountry(s, country, recent));
  const routes = allRoutes.filter((r) =>
    inCountry({ country: r.country, id: r.from.place }, country, recent),
  );
  const elsewhere = (made: { country?: string } | null) =>
    Boolean(made?.country && country && made.country !== country);
  const followed = !following || elsewhere(following) || over(following, now) ? null : following;
  const live = followed && Promise.all([liveJourney(planner, followed), nextOnes(planner, followed, now)]);
  // While a journey is followed the page is drawn every minute: the kept stops and routes are asked for once in five,
  // from a moment at least a minute gone, by which the cache knows to keep them that long (cache.ts).
  const from = followed
    ? new Date(Math.floor((now.getTime() - MINUTE) / FIVE_MINUTES) * FIVE_MINUTES)
    : undefined;
  let down = false;
  const planned = Promise.all(
    routes.slice(0, MAX_ROUTES).map(async (route): Promise<RouteNow> => {
      const journeys = await planner.plan(route.from.place, route.to.place, { at: from ?? now }).catch(() => {
        down = true;
        return [] as Journey[];
      });
      return {
        route,
        journey: journeys.find((j) => Date.parse(j.start) >= now.getTime() - 60_000) ?? journeys[0],
      };
    }),
  );
  const boards = await Promise.all(
    stops.slice(0, MAX_STOPS).map((stop) =>
      planner.departures(stop.id, from).then(
        (b) => ({ ...b, stop }),
        () => {
          down = true;
          return null;
        },
      ),
    ),
  );
  const soon = boards.flatMap((b) =>
    b ? linesOf(b.departures, now).map((l): Soon => ({ ...l, stop: b.stop, tz: b.tz })) : [],
  );
  await Promise.all(
    soon
      .filter((s) => s.first.tripId)
      .sort((a, b) => Date.parse(a.first.time) - Date.parse(b.first.time))
      .slice(0, followed ? 0 : MAX_TRIPS)
      .map(async (s) => {
        s.trip = await planner.trip(s.first.tripId as string).catch(() => undefined);
      }),
  );
  const routesNow = await planned;
  // NS prices for the routes' NS train rides; the last plan has its own from when it was made.
  if (prices)
    await prices.price(routesNow.flatMap((r) => (r.journey ? [r.journey] : []))).catch(() => undefined);
  const [journey, next] = (await live) ?? [];
  if (followed && journey) await store.followNow(followed.key, journey, next);
  return {
    country,
    recent,
    stops,
    soon,
    routes: routesNow,
    found: elsewhere(found) ? null : found,
    // (A search or plan made in another country waits there.)
    plan: elsewhere(plan) ? null : plan,
    notify: followed ? await store.notifications() : undefined,
    follow: followed && journey ? { ...followed, journey, next } : null,
    down: down && soon.length === 0,
    now,
  };
}
