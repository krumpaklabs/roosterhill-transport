import type { ActionResult, Suggestion } from "@roosterhill/connector";
import { ArgError } from "@roosterhill/connector/args";
import { countryCode } from "./countries";
import type { NsPrices } from "./ns";
import {
  type Found,
  type LastPlan,
  type PageData,
  type RouteNow,
  type Soon,
  shortName,
  stopDetail,
} from "./page";
import type { SavedStop, TransportStore } from "./store";
import { resolvePlace } from "./tools";
import { type Departure, type Journey, type Stop, type Transitous, TransitousError } from "./transitous";

// The Transport page's data and its buttons. Departures and plans come from Transitous through the cache, so a page
// drawn again within a minute asks Transitous nothing new.

type Store = DurableObjectStub<TransportStore>;

const PAGE = "/c/transport";
/** Stops and routes asked about per page: enough for a day's travel, few enough to stay a light Transitous user. */
const MAX_STOPS = 4;
const MAX_ROUTES = 5;
/** Under Your stops, per stop: the platforms (directions) shown, and the lines shown on each. */
const MAX_WAYS = 4;
const MAX_PER_WAY = 2;
const MAX_SUGGEST = 8;

/** A picked stop id as Transitous gave it (nl-OpenOV_stoparea:123): no spaces, and short. */
const STOP_ID = /^[^\s]{3,120}$/;

const isStopId = (place: string) => STOP_ID.test(place);

/**
 * Stops for From and To as the Person types: their own stops that match first, then every stop Transitous knows in
 * their country. Each one's value is its stop id, so the plan doesn't have to guess which "Centraal" was meant.
 */
export async function suggestStops(store: Store, planner: Transitous, q: string): Promise<Suggestion[]> {
  const text = q.trim().toLowerCase();
  if (text.length < 2) return [];
  const [kept, country] = await Promise.all([store.stops(), store.country()]);
  const mine = kept
    .filter((s) => s.name.toLowerCase().includes(text))
    .map((s): Suggestion => ({ value: s.id, label: shortName(s.name), detail: "Your stop" }));
  const found = await planner.stops(q.trim(), { country: country ?? undefined }).catch(() => [] as Stop[]);
  const seen = new Set([...kept.map((s) => s.id), ...mine.map((s) => s.label)]);
  const more: Suggestion[] = [];
  for (const s of found) {
    const label = shortName(s.name);
    const detail = stopDetail(s);
    const key = `${label}|${detail ?? ""}`;
    if (seen.has(s.id) || seen.has(key)) continue;
    seen.add(key);
    more.push({ value: s.id, label, ...(detail ? { detail } : {}) });
  }
  return [...mine, ...more].slice(0, MAX_SUGGEST);
}

export async function loadPage(
  store: Store,
  planner: Transitous,
  now = new Date(),
  prices?: NsPrices,
): Promise<PageData> {
  const [country, recent, stops, routes, found, plan] = await Promise.all([
    store.country(),
    store.recentCountries(),
    store.stops(),
    store.routes(),
    store.memo("found").then((v) => parse<Found>(v)),
    store.memo("plan").then((v) => parse<LastPlan>(v)),
  ]);
  let down = false;
  const boards = await Promise.all(
    stops.slice(0, MAX_STOPS).map((stop) =>
      planner.departures(stop.id, 20).then(
        (b) => ({ ...b, stop }),
        () => {
          down = true;
          return null;
        },
      ),
    ),
  );
  const soon = nextOfEachLine(
    boards.filter((b) => b !== null),
    now,
  );
  await Promise.all(
    soon.map(async (s) => {
      if (!s.first.tripId) return;
      const trip = await planner.trip(s.first.tripId).catch(() => undefined);
      if (trip) s.trip = trip;
    }),
  );
  const routesNow: RouteNow[] = await Promise.all(
    routes.slice(0, MAX_ROUTES).map(async (route) => {
      const journeys = await planner.plan(route.from.place, route.to.place, { at: now }).catch(() => {
        down = true;
        return [] as Journey[];
      });
      return {
        route,
        journey: journeys.find((j) => Date.parse(j.start) >= now.getTime() - 60_000) ?? journeys[0],
      };
    }),
  );
  // NS prices for the routes' NS train rides; the last plan has its own from when it was made.
  if (prices)
    await prices.price(routesNow.flatMap((r) => (r.journey ? [r.journey] : []))).catch(() => undefined);
  return {
    country,
    recent,
    stops,
    soon,
    routes: routesNow,
    found,
    plan,
    down: down && soon.length === 0,
    now,
  };
}

/** Per stop, each line to each place once, with its next two times; soonest first within each stop. */
export function nextOfEachLine(
  boards: { stop: SavedStop; tz?: string | undefined; departures: Departure[] }[],
  now: Date,
): Soon[] {
  const out: Soon[] = [];
  for (const b of boards) {
    const byLine = new Map<string, Soon>();
    for (const d of b.departures) {
      // Transitous also sends what left in the last minute: gone is gone.
      if (Date.parse(d.time) < now.getTime() - 30_000) continue;
      const key = `${d.line}|${d.headsign}`;
      const seen = byLine.get(key);
      if (!seen) byLine.set(key, { stop: b.stop, tz: b.tz, first: d });
      else if (!seen.next) seen.next = d;
      else if (!seen.after) seen.after = d;
    }
    // Each stop on its own, soonest first: a few platforms (each a direction), a few lines each, so one busy
    // station doesn't push the others off.
    const perWay = new Map<string, number>();
    for (const s of [...byLine.values()].sort(
      (a, b) => Date.parse(a.first.time) - Date.parse(b.first.time),
    )) {
      const way = s.first.quay ?? s.first.track ?? "";
      const n = perWay.get(way) ?? 0;
      if (n === 0 && perWay.size >= MAX_WAYS) continue;
      if (n >= MAX_PER_WAY) continue;
      perWay.set(way, n + 1);
      out.push(s);
    }
  }
  return out;
}

/** A From or To field: the stop picked from the suggestions when there is one, else the stop the text names. */
async function placeOf(
  planner: Transitous,
  fields: Record<string, string>,
  name: string,
  label: string,
  country: string | undefined,
  kept: SavedStop[],
) {
  const text = field(fields, name, label);
  const id = fields[`${name}Id`]?.trim();
  if (id && STOP_ID.test(id)) return { name: text, place: id };
  return resolvePlace(planner, text, country, kept);
}

/**
 * When to plan for: now or in so many minutes (the bar), or leaving at or arriving by a clock time (the options
 * window), read on the clock of the last plan's place.
 */
function whenFrom(fields: Record<string, string>, now: Date, last: LastPlan | null) {
  const when = fields.when ?? "0";
  const time = fields.time ?? "";
  if ((when === "leave" || when === "arrive") && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    const tz = last?.journeys[0]?.legs[0]?.from.tz ?? "UTC";
    return { when, time, at: clockToday(time, tz, now), arriveBy: when === "arrive" };
  }
  const minutes = ["15", "30", "60"].includes(when) ? when : "0";
  return { when: minutes, at: new Date(now.getTime() + Number(minutes) * 60_000), arriveBy: false };
}

/** Today's `hh:mm` on the clock of `tz`, as a moment. */
export function clockToday(hhmm: string, tz: string, now: Date): Date {
  const parts = (d: Date) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: tz,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
        .formatToParts(d)
        .map((x) => [x.type, x.value]),
    );
    const at = (k: string) => Number(p[k] ?? 0);
    return Date.UTC(at("year"), at("month") - 1, at("day"), at("hour"), at("minute"));
  };
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  const local = new Date(parts(now));
  const wanted = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), h, m);
  // The zone's offset at that moment: the wall clock there minus the moment itself.
  const offset = parts(new Date(wanted)) - wanted;
  return new Date(wanted - offset);
}

const parse = <T>(json: string | null): T | null => (json === null ? null : (JSON.parse(json) as T));

function field(fields: Record<string, string>, name: string, label: string): string {
  const value = (fields[name] ?? "").trim();
  if (!value) throw new ArgError(`${label} is empty.`);
  if (value.length > 100) throw new ArgError(`${label} is too long.`);
  return value;
}

/** A button on the Transport page. Anything it couldn't do comes back as a line on the page. */
export async function act(
  store: Store,
  planner: Transitous,
  action: string,
  fields: Record<string, string>,
  now = new Date(),
  prices?: NsPrices,
): Promise<ActionResult> {
  try {
    switch (action) {
      case "country": {
        const code = countryCode(fields.country ?? "");
        if (!code) throw new ArgError("Choose a country from the list.");
        await store.setCountry(code);
        return { redirect: PAGE };
      }
      case "find-stop": {
        const q = field(fields, "q", "Stop or station");
        const stops = await planner.stops(q, { country: (await store.country()) ?? undefined });
        // A stop picked from the suggestions comes first and ticked, even when the search ranks it lower.
        const picked = stops.find((s) => s.id === fields.qId);
        const found: Found = {
          q,
          stops: picked ? [picked, ...stops.filter((s) => s !== picked)].slice(0, 8) : stops.slice(0, 8),
          ...(picked ? { picked: picked.id } : {}),
        };
        await store.setMemo("found", JSON.stringify(found));
        return { redirect: `${PAGE}#add-stop` };
      }
      case "add-stops": {
        // Only stops the last search found, so the page never keeps an id or a name the Person didn't see.
        const found = parse<Found>(await store.memo("found"))?.stops ?? [];
        const ids = (fields.ids ?? "").split("\n").filter(Boolean);
        const picked = found.filter((s) => ids.includes(s.id));
        if (picked.length === 0)
          throw new ArgError(ids.length ? "Search for the stop again." : "Tick a stop to add.");
        const kept = await store.stops();
        const adding = picked.filter((s) => !kept.some((k) => k.id === s.id));
        if (kept.length + adding.length > MAX_STOPS)
          throw new ArgError(`Up to ${MAX_STOPS} stops show here. Remove one to add another.`);
        for (const stop of adding)
          await store.saveStop({
            id: stop.id,
            name: stop.name,
            lat: stop.lat,
            lon: stop.lon,
            country: stop.country,
          });
        const names = adding.map((s) => shortName(s.name));
        const text = names.length === 1 ? `${names[0]} added.` : `${names.length} stops added.`;
        return { notice: { kind: "ok", text }, redirect: `${PAGE}#add-stop` };
      }
      case "remove-stop": {
        await store.removeStop(fields.id ?? "");
        return {
          notice: { kind: "ok", text: "Stop removed." },
          redirect: fields.back === "add-stop" ? `${PAGE}#add-stop` : PAGE,
        };
      }
      case "save-route": {
        const name = field(fields, "name", "Name");
        const [country, kept] = await Promise.all([store.country(), store.stops()]);
        const code = country ?? undefined;
        const from = await placeOf(planner, fields, "from", "From", code, kept);
        const to = await placeOf(planner, fields, "to", "To", code, kept);
        await store.saveRoute({ name, from, to });
        return { notice: { kind: "ok", text: `${name} kept.` }, redirect: PAGE };
      }
      case "remove-route": {
        await store.removeRoute(fields.name ?? "");
        return { notice: { kind: "ok", text: "Route removed." }, redirect: PAGE };
      }
      case "plan": {
        const [country, kept] = await Promise.all([store.country(), store.stops()]);
        const code = country ?? undefined;
        const from = await placeOf(planner, fields, "from", "From", code, kept);
        const to = await placeOf(planner, fields, "to", "To", code, kept);
        const { when, at, arriveBy, time } = whenFrom(fields, now, parse<LastPlan>(await store.memo("plan")));
        const journeys = await planner.plan(from.place, to.place, { at, arriveBy });
        if (prices) await prices.price(journeys).catch(() => undefined);
        const plan: LastPlan = {
          from: from.name,
          to: to.name,
          ...(isStopId(from.place) ? { fromId: from.place } : {}),
          ...(isStopId(to.place) ? { toId: to.place } : {}),
          when,
          ...(time ? { time } : {}),
          journeys,
        };
        await store.setMemo("plan", JSON.stringify(plan));
        return { redirect: `${PAGE}#journeys` };
      }
      default:
        return { notice: { kind: "error", text: "That button isn't known." } };
    }
  } catch (error) {
    if (error instanceof ArgError || error instanceof TransitousError)
      return { notice: { kind: "error", text: error.message } };
    if (error instanceof TypeError)
      return { notice: { kind: "error", text: "The journey planner can't be reached right now." } };
    throw error;
  }
}
