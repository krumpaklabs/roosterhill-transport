import type { Caller, ToolResult } from "@roosterhill/connector";
import { failed } from "@roosterhill/connector/answer";
import { ArgError, num, str } from "@roosterhill/connector/args";
import { CAN_COME_BACK } from "@roosterhill/connector/bin";
import type { Fetch } from "@roosterhill/connector/outside";
import { COUNTRIES, countryCode } from "./countries";
import { type Asking, followJourney, leavingSoon, ok, planJourney, soonest } from "./journeys/journey-tools";
import { resolvePlace } from "./journeys/places";
import { departuresCard, savedStopCard } from "./look/cards";
import { type Departure, SOURCES_URL, type Stop, Transitous, TransitousError } from "./services/transitous";
import { GUIDE } from "./skill";
import { linesOf } from "./stations/station";
import { transportStoreFor } from "./store";
import { departuresWidget } from "./widgets";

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
  const asked: Asking = { store, planner, now, isNew: caller.look === "new", streets };
  try {
    switch (tool) {
      case "guide":
        return { text: GUIDE };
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
          ...(caller.look === "new"
            ? { card: departuresCard(here, str(args, "stop"), saved, now) }
            : {
                widget: departuresWidget({
                  stop: name,
                  id: stop.place,
                  tz,
                  lines: linesOf(departures, now),
                  saved,
                  now,
                }),
              }),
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
      case "save_stop": {
        const code = str(args, "country", true);
        const [id, name] = [str(args, "stop_id"), str(args, "name")];
        await store.saveStop({
          id,
          name,
          lat: num(args, "lat"),
          lon: num(args, "lon"),
          country: (code ? countryCode(code) : undefined) ?? (await store.country()) ?? undefined,
        });
        const { tz, departures } = await planner
          .departures(id)
          .catch(() => ({ tz: undefined, departures: [] as Departure[] }));
        const here = { id, name, tz, departures };
        return {
          text: `Kept ${name}.`,
          ...(caller.look === "new"
            ? { card: savedStopCard(here, now) }
            : {
                widget: departuresWidget({
                  stop: name,
                  id,
                  tz,
                  lines: linesOf(departures, now),
                  saved: true,
                  now,
                }),
              }),
        };
      }
      case "remove_stop":
        return (await store.removeStop(str(args, "stop_id")))
          ? { text: `Removed. ${CAN_COME_BACK}` }
          : { text: "No kept stop has that id.", isError: true };
      case "save_route": {
        const code = (await store.country()) ?? undefined;
        const kept = await store.stops();
        const name = str(args, "name");
        const from = await resolvePlace(planner, str(args, "from"), code, kept);
        const to = await resolvePlace(planner, str(args, "to"), code, kept);
        await store.saveRoute({ name, from, to, country: code });
        return { text: `Saved ${name}: ${from.name} to ${to.name}.` };
      }
      case "remove_route":
        return (await store.removeRoute(str(args, "name"), await store.country()))
          ? { text: `Removed. ${CAN_COME_BACK}` }
          : { text: "No route has that name.", isError: true };
      case "set_country": {
        const code = country({ country: str(args, "country") }, null) as string;
        await store.setCountry(code);
        return { text: `Getting around in ${COUNTRIES[code]}.` };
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
