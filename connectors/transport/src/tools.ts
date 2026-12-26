import type { Caller, ToolResult } from "@roosterhill/connector";
import { failed, problem } from "@roosterhill/connector/answer";
import { ArgError, num, obj, str } from "@roosterhill/connector/args";
import { CAN_COME_BACK } from "@roosterhill/connector/bin";
import type { Fetch } from "@roosterhill/connector/outside";
import { guideAnswer } from "@roosterhill/connector/skill";
import { COUNTRIES, countryCode } from "./countries";
import { type Asking, followJourney, leavingSoon, ok, planJourney, soonest } from "./journeys/journey-tools";
import { resolvePlace } from "./journeys/places";
import { MAX_STOPS, MOST_ROUTES } from "./load";
import { departuresCard, savedStopCard } from "./look/cards";
import { type Departure, SOURCES_URL, type Stop, Transitous, TransitousError } from "./services/transitous";
import { SKILL } from "./skill";
import { transportStoreFor } from "./store";

function country(args: Record<string, unknown>, fallback: string | null): string | undefined {
  const given = str(args, "country", true);
  if (given === undefined) return fallback ?? undefined;
  const code = countryCode(given);
  if (!code)
    throw new ArgError(
      `Transport doesn't cover ${given} yet. It covers: ${Object.values(COUNTRIES).join(", ")}.`,
    );
  return code;
}

const stopOut = (s: Stop) => ({
  id: s.id,
  name: s.name,
  area: s.area,
  country: s.country,
  lat: s.lat,
  lon: s.lon,
});

export { TOOLS } from "./tool-list";

export async function call(
  env: Env,
  caller: Caller,
  tool: string,
  args: Record<string, unknown>,
  planner = new Transitous(),
  streets?: Fetch,
): Promise<ToolResult> {
  const store = transportStoreFor(env, caller.email);
  const now = new Date();
  const asked: Asking = { store, planner, now, streets };
  try {
    switch (tool) {
      case "guide":
        return guideAnswer(SKILL, args);
      case "find_stop": {
        const code = country(args, await store.country());
        const stops = await planner.stops(str(args, "query"), { country: code });
        return ok({
          country: code && COUNTRIES[code],
          stops: stops.slice(0, 10).map(stopOut),
          source: SOURCES_URL,
        });
      }
      case "departures": {
        const count = Math.min(20, Math.max(1, Math.round(num(args, "count", true) ?? 8)));
        const kept = await store.stops();
        const stop = await resolvePlace(
          planner,
          str(args, "stop"),
          (await store.country()) ?? undefined,
          kept,
        );
        const { stop: name, tz, departures } = await planner.departures(stop.place);
        const saved = kept.some((k) => k.id === stop.place);
        const here = { id: stop.place, name, tz, departures };
        return {
          ...ok({ stop: name, departures: soonest(departures, count), source: SOURCES_URL }),
          card: departuresCard(here, str(args, "stop"), saved, now),
        };
      }
      case "plan_journey":
        return await planJourney(asked, args);
      case "follow_journey":
        return await followJourney(asked, args);
      case "leaving_soon":
        return await leavingSoon(asked);
      case "saved": {
        const code = await store.country();
        return ok({
          country: code && COUNTRIES[code],
          stops: await store.stops(),
          routes: await store.routes(),
        });
      }
      case "save":
        return await save(asked, args);
      case "remove": {
        const [id, route] = [str(args, "stop_id", true), str(args, "route", true)];
        if ((id === undefined) === (route === undefined))
          throw new ArgError("Give stop_id or route: the one to remove.");
        const gone =
          id === undefined
            ? await store.removeRoute(str(args, "route"), await store.country())
            : await store.removeStop(id);
        if (gone) return { text: `Removed. ${CAN_COME_BACK}` };
        return problem(id === undefined ? "No route has that name." : "No kept stop has that id.");
      }
      default:
        return { text: `Transport has no tool called ${tool}.`, isError: true };
    }
  } catch (error) {
    return failed(error, (e) => {
      if (e instanceof TransitousError) return e.message;
      if (e instanceof TypeError) return "The journey planner can't be reached right now.";
      return undefined;
    });
  }
}

/** Keeps a stop, a route or the country, one at a time. */
async function save({ store, planner, now }: Asking, args: Record<string, unknown>): Promise<ToolResult> {
  const given = ["stop", "route", "country"].filter((what) => args[what] !== undefined);
  if (given.length !== 1) throw new ArgError("Give one of stop, route or country: what to keep.");
  const kept = (await store.country()) ?? undefined;
  if (args.stop !== undefined) {
    const stop = obj(args.stop, "stop");
    const [id, name, code] = [str(stop, "id"), str(stop, "name"), str(stop, "country", true)];
    const done = await store.saveStop({
      id,
      name,
      lat: num(stop, "lat"),
      lon: num(stop, "lon"),
      country: (code ? countryCode(code) : undefined) ?? kept,
    });
    if (done === "full")
      return problem(
        `${MAX_STOPS} stops are kept there already, as many as the page shows. Remove one first.`,
      );
    if (done === "already") {
      const called = (await store.stops()).find((s) => s.id === id)?.name ?? name;
      return { text: `Kept already, as ${called}.` };
    }
    const { tz, departures } = await planner
      .departures(id)
      .catch(() => ({ tz: undefined, departures: [] as Departure[] }));
    return { text: `Kept ${name}.`, card: savedStopCard({ id, name, tz, departures }, now) };
  }
  if (args.route !== undefined) {
    const route = obj(args.route, "route");
    const [name, stops] = [str(route, "name"), await store.stops()];
    const from = await resolvePlace(planner, str(route, "from"), kept, stops);
    const to = await resolvePlace(planner, str(route, "to"), kept, stops);
    const was = await store.saveRoute({ name, from, to, country: kept });
    if (was === "full") return problem(`There are ${MOST_ROUTES} routes already. Remove one first.`);
    const before = was
      ? ` It was ${was.from.name} to ${was.to.name}.${was.leaves ? ` It still leaves usually at ${was.leaves}.` : ""}`
      : "";
    return { text: `Saved ${name}: ${from.name} to ${to.name}.${before}` };
  }
  const code = country({ country: str(args, "country") }, null) as string;
  await store.setCountry(code);
  return { text: `Getting around in ${COUNTRIES[code]}.` };
}
