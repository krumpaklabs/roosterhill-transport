import type { ActionResult } from "@roosterhill/connector";
import { ArgError } from "@roosterhill/connector/args";
import { countryCode } from "./countries";
import type { LastPlan, PageData, RouteNow, Soon } from "./page";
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
const MAX_SOON = 8;

export async function loadPage(store: Store, planner: Transitous, now = new Date()): Promise<PageData> {
  const [country, recent, stops, routes, found, plan] = await Promise.all([
    store.country(),
    store.recentCountries(),
    store.stops(),
    store.routes(),
    store.memo("found").then((v) => parse<Stop[]>(v)),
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

/** Per stop, each line to each place once, with its next two times; soonest first across all stops. */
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
    out.push(...byLine.values());
  }
  return out.sort((a, b) => Date.parse(a.first.time) - Date.parse(b.first.time)).slice(0, MAX_SOON);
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
        const found = await planner.stops(q, { country: (await store.country()) ?? undefined });
        await store.setMemo("found", JSON.stringify(found.slice(0, 8)));
        return { redirect: `${PAGE}#add-stop` };
      }
      case "add-stop": {
        const found = parse<Stop[]>(await store.memo("found")) ?? [];
        const stop = found.find((s) => s.id === fields.id);
        if (!stop) throw new ArgError("Search for the stop again.");
        await store.saveStop({
          id: stop.id,
          name: stop.name,
          lat: stop.lat,
          lon: stop.lon,
          country: stop.country,
        });
        await store.setMemo("found", "null");
        return { notice: { kind: "ok", text: `${stop.name} added.` }, redirect: PAGE };
      }
      case "remove-stop": {
        await store.removeStop(fields.id ?? "");
        return { notice: { kind: "ok", text: "Stop removed." }, redirect: PAGE };
      }
      case "save-route": {
        const name = field(fields, "name", "Name");
        const [country, kept] = await Promise.all([store.country(), store.stops()]);
        const code = country ?? undefined;
        const from = await resolvePlace(planner, field(fields, "from", "From"), code, kept);
        const to = await resolvePlace(planner, field(fields, "to", "To"), code, kept);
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
        const from = await resolvePlace(planner, field(fields, "from", "From"), code, kept);
        const to = await resolvePlace(planner, field(fields, "to", "To"), code, kept);
        const { when, at, arriveBy, time } = whenFrom(fields, now, parse<LastPlan>(await store.memo("plan")));
        const journeys = await planner.plan(from.place, to.place, { at, arriveBy });
        const plan: LastPlan = { from: from.name, to: to.name, when, ...(time ? { time } : {}), journeys };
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
