// Gathers what the Transport page shows. Departures and plans come from Transitous through the cache, so a page drawn
// again within a minute asks Transitous nothing new.
import type { Suggestion } from "@roosterhill/connector";
import type { Following, LastPlan, PageData, RouteNow, Soon, StopBoard, Travel } from "./data";
import { liveJourney, over } from "./follow/follow";
import { nextOnes } from "./follow/next-one";
import type { Journey } from "./journeys/legs";
import { clockToday } from "./services/clock";
import type { Stop, Transitous } from "./services/transitous";
import { linesOf } from "./stations/station";
import type { Memo, SavedRoute, SavedStop, TransportStore } from "./store";
import { say } from "./words/words";
import { shortName, stopDetail } from "./words/written";

type Store = DurableObjectStub<TransportStore>;

/** Stops asked about per page, and routes at a time: enough for a day's travel, few enough to stay a light Transitous user. */
/** More than anyone takes often; all of them come along with each page. */
export const MOST_ROUTES = 50;
export const MAX_STOPS = 4;
export const MAX_ROUTES = 5;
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
        detail: say("Your stop"),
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

/**
 * What leaves from each stop in the next hour, with `first` or else the first after it. One that can't be asked is left
 * out.
 */
export async function stopBoards(
  planner: Transitous,
  stops: SavedStop[],
  { from, first }: { from?: Date | undefined; first: boolean },
  lost: (what: string) => void,
): Promise<StopBoard[]> {
  const boards = await Promise.all(
    stops.slice(0, MAX_STOPS).map(async (stop): Promise<StopBoard[]> => {
      try {
        const board = await planner.departures(stop.id, from);
        const quiet = first && !board.departures.length;
        const next = quiet ? await planner.nextDeparture(stop.id).catch(() => undefined) : undefined;
        return [{ ...board, stop, next }];
      } catch {
        lost(stop.name);
        return [];
      }
    }),
  );
  return boards.flat();
}

/** How long before the usual time to leave a route is planned for that time. */
const BEFORE_MS = 12 * 3_600_000;

/** When a route is planned for: its usual time when that is still to come today, else undefined for now. */
export async function leavesAt(
  planner: Transitous,
  { leaves, from }: SavedRoute,
  now: Date,
): Promise<Date | undefined> {
  const tz = leaves && (await planner.timeZone(from.place).catch(() => undefined));
  if (!leaves || !tz) return undefined;
  const at = clockToday(leaves, tz, now);
  const left = at.getTime() - now.getTime();
  return left > 0 && left < BEFORE_MS ? at : undefined;
}

/** Each route with the journey to take now: only when the Person asks, never for a page being opened. */
export const routesAt = (
  planner: Transitous,
  routes: SavedRoute[],
  { now, travel }: { now: Date; travel?: Travel | undefined },
  lost: (what: string) => void,
) =>
  Promise.all(
    routes.slice(0, MAX_ROUTES).map(async (route): Promise<RouteNow> => {
      const at = (await leavesAt(planner, route, now)) ?? now;
      const all = await planner.plan(route.from.place, route.to.place, { at, travel }).catch(() => {
        lost(route.name);
        return [] as Journey[];
      });
      const left = Math.max(now.getTime(), at.getTime()) - MINUTE;
      return { route, journey: all.find((j) => Date.parse(j.start) >= left) ?? all[0], all };
    }),
  );

export async function loadPage(store: Store, planner: Transitous, now = new Date()): Promise<PageData> {
  const { country, recent, stops: allStops, memos } = await store.kept();
  const memo = <T>(key: Memo) => parse<T>(memos[key] ?? null);
  const plan = memo<LastPlan>("plan");
  const [following, travel] = [memo<Following>("follow"), memo<Travel>("travel") ?? undefined];
  const stops = allStops.filter((s) => inCountry(s, country, recent));
  const elsewhere = (made: { country?: string } | null) =>
    Boolean(made?.country && country && made.country !== country);
  const followed = !following || elsewhere(following) || over(following, now) ? null : following;
  const live =
    followed && Promise.all([liveJourney(planner, followed), nextOnes(planner, followed, now, travel)]);
  // While a journey is followed the page is drawn every minute: the kept stops are asked for once in five,
  // from a moment at least a minute gone, by which the cache knows to keep them that long (cache.ts).
  const from = followed
    ? new Date(Math.floor((now.getTime() - MINUTE) / FIVE_MINUTES) * FIVE_MINUTES)
    : undefined;
  const failed: string[] = [];
  const lost = (what: string) => failed.push(what);
  const boards = await stopBoards(planner, stops, { from, first: true }, lost);
  const soon = boards.flatMap((b) =>
    linesOf(b.departures, now).map((l): Soon => ({ ...l, stop: b.stop, tz: b.tz })),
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
  const [journey, next] = (await live) ?? [];
  if (followed && journey) await store.followNow(followed.key, journey, next);
  return {
    country,
    recent,
    stops,
    soon,
    boards,
    // (One made in another country waits there.)
    plan: elsewhere(plan) ? null : plan,
    notify: followed ? await store.notifications() : undefined,
    follow: followed && journey ? { ...followed, journey, next } : null,
    down: failed.length > 0 && soon.length === 0,
    now,
  };
}
