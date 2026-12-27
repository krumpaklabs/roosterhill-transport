import type { Caller, ToolResult } from "@roosterhill/connector";
import { failed, problem } from "@roosterhill/connector/answer";
import { ArgError, num, obj, str } from "@roosterhill/connector/args";
import { CAN_COME_BACK } from "@roosterhill/connector/bin";
import type { Fetch } from "@roosterhill/connector/outside";
import { guideAnswer } from "@roosterhill/connector/skill";
import { COUNTRIES, countryCode } from "./countries";
import { type Asking, followJourney, leavingSoon, ok, planJourney, soonest } from "./journeys/journey-tools";
import { resolvePlace } from "./journeys/places";
import { MAX_STOPS, MOST_DESTINATIONS } from "./load";
import { departuresCard, savedStopCard } from "./look/cards";
import { withoutRoute } from "./old-names";
import { type Departure, SOURCES_URL, type Stop, Transitous, TransitousError } from "./services/transitous";
import { SKILL } from "./skill";
import { transportStoreFor } from "./store";
import { isSpot } from "./words/written";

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
  sent: Record<string, unknown>,
  planner = new Transitous(),
  streets?: Fetch,
): Promise<ToolResult> {
  const store = transportStoreFor(env, caller.email);
  const now = new Date();
  const args = withoutRoute(tool, sent);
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
        const { stop: name, tz, departures, savedAt } = await planner.departures(stop.place);
        const saved = kept.some((k) => k.id === stop.place);
        const here = { id: stop.place, name, tz, departures };
        return {
          ...ok({
            stop: name,
            departures: soonest(departures, count),
            ...(savedAt ? { savedAt } : {}),
            source: SOURCES_URL,
          }),
          card: departuresCard(here, str(args, "stop"), saved, now),
        };
      }
      case "plan_journey":
        return await planJourney(asked, args);
      case "follow_journey":
        return await followJourney(asked, args);
      case "leaving_soon":
        return await leavingSoon(asked, args);
      case "saved": {
        const code = await store.country();
        return ok({
          country: code && COUNTRIES[code],
          stops: await store.stops(),
          destinations: (await store.destinations()).map(({ name, to, country: of }) => ({
            name,
            place: to.name,
            id: to.place,
            country: of,
          })),
        });
      }
      case "save":
        return await save(asked, args);
      case "remove": {
        const [id, name] = [str(args, "stop_id", true), str(args, "destination", true)];
        if ((id === undefined) === (name === undefined))
          throw new ArgError("Give stop_id or destination: the one to remove.");
        const gone =
          id === undefined
            ? await store.removeDestination(str(args, "destination"), await store.country())
            : await store.removeStop(id);
        if (gone) return { text: `Removed. ${CAN_COME_BACK}` };
        return problem(id === undefined ? "No destination has that name." : "No kept stop has that id.");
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

/** Keeps a stop, a destination or the country, one at a time. */
async function save({ store, planner, now }: Asking, args: Record<string, unknown>): Promise<ToolResult> {
  const given = ["stop", "destination", "country"].filter((what) => args[what] !== undefined);
  if (given.length !== 1) throw new ArgError("Give one of stop, destination or country: what to keep.");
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
  if (args.destination !== undefined) {
    const destination = obj(args.destination, "destination");
    const [name, asked] = [str(destination, "name"), str(destination, "place")];
    const found = await resolvePlace(planner, asked, kept, await store.stops());
    // A bare spot has no better name than the Person's own.
    const to = { ...found, name: isSpot(found.place) ? name : found.name };
    const was = await store.saveDestination({ name, to, country: kept });
    if (was === "full")
      return problem(`There are ${MOST_DESTINATIONS} destinations already. Remove one first.`);
    const before = was && was.to.place !== to.place ? ` It was ${was.to.name}.` : "";
    return { text: `Saved ${name}${to.name === name ? "" : `: ${to.name}`}.${before}` };
  }
  const code = country({ country: str(args, "country") }, null) as string;
  await store.setCountry(code);
  return { text: `Getting around in ${COUNTRIES[code]}.` };
}
