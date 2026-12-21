import type { Caller, ConnectorTool, ToolResult } from "@roosterhill/connector";
import { failed } from "@roosterhill/connector/answer";
import { ArgError, num, str } from "@roosterhill/connector/args";
import { COUNTRIES, countryCode } from "./countries";
import { GUIDE } from "./skill";
import { nextStop } from "./station";
import { type SavedStop, transportStoreFor } from "./store";
import { type Departure, SOURCES_URL, type Stop, Transitous, TransitousError } from "./transitous";
import { departuresWidget, journeyWidget } from "./widgets";

const place = {
  type: "string",
  description:
    "A stop id from find_stop, a 'lat,lon' pair, or a stop's name (the best match in the Person's country is used).",
};

/** Named to the Agent before each answer that carries it (the tool's `outside`). */
const FROM_OPERATORS = "stop names, line names and notices, written by transport operators";

export const TOOLS: ConnectorTool[] = [
  {
    name: "guide",
    title: "How to use Transport",
    description:
      "How to help the Person get around with RoosterHill Transport. Read it before the other tools.",
    inputSchema: { type: "object" },
  },
  {
    name: "find_stop",
    outside: FROM_OPERATORS,
    title: "Find a stop",
    description: "Finds stops and stations by name, in the Person's country unless another is given.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "What to look for, such as 'Amsterdam Centraal' or 'Slavija'.",
        },
        country: {
          type: "string",
          description: "A country name or ISO code; the Person's country when left out.",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "departures",
    outside: FROM_OPERATORS,
    title: "Departures from a stop",
    description:
      "The next departures from a stop, with live delays and tracks where the operator shares them. The Person sees " +
      "them as a card in the chat.",
    widget: true,
    inputSchema: {
      type: "object",
      properties: {
        stop: place,
        count: { type: "number", description: "How many, 1 to 20; 8 when left out." },
      },
      required: ["stop"],
    },
  },
  {
    name: "plan_journey",
    outside: FROM_OPERATORS,
    title: "Plan a journey",
    description:
      "Journeys door to door on public transport: each with its walks, lines, stops on the way, tracks and live " +
      "delays. Leaves now unless a time is given. It finds no fares and never books. The Person sees the first " +
      "journey as a card in the chat.",
    widget: true,
    inputSchema: {
      type: "object",
      properties: {
        from: place,
        to: place,
        time: { type: "string", description: "An ISO date and time, such as 2026-12-21T08:30:00+01:00." },
        arrive_by: {
          type: "boolean",
          description: "True when the time is when to arrive, not when to leave.",
        },
      },
      required: ["from", "to"],
    },
  },
  {
    name: "leaving_soon",
    outside: FROM_OPERATORS,
    title: "Leaving soon",
    description: "The next few departures from each stop the Person keeps.",
    inputSchema: { type: "object" },
  },
  {
    name: "saved",
    title: "Saved stops and routes",
    description: "The Person's country, the stops they keep and their routes, such as Home to work.",
    inputSchema: { type: "object" },
  },
  {
    name: "save_stop",
    title: "Keep a stop",
    description: "Keeps a stop on the Person's page, under Your stops. Find it with find_stop first.",
    inputSchema: {
      type: "object",
      properties: {
        stop_id: { type: "string", description: "The id from find_stop." },
        name: { type: "string" },
        lat: { type: "number" },
        lon: { type: "number" },
        country: { type: "string", description: "Its ISO country code, from find_stop." },
      },
      required: ["stop_id", "name", "lat", "lon"],
    },
  },
  {
    name: "remove_stop",
    deletes: true,
    title: "Remove a stop",
    description: "Takes a kept stop off the Person's page.",
    inputSchema: { type: "object", properties: { stop_id: { type: "string" } }, required: ["stop_id"] },
  },
  {
    name: "save_route",
    title: "Save a route",
    description:
      "Saves a trip the Person makes often, such as Home to work, replacing one with the same name.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Its name, such as 'Home to work'." },
        from: place,
        to: place,
      },
      required: ["name", "from", "to"],
    },
  },
  {
    name: "remove_route",
    deletes: true,
    title: "Remove a route",
    description: "Removes one of the Person's saved routes, by name.",
    inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
  },
  {
    name: "set_country",
    title: "Set the country",
    description: "Sets the country the Person is getting around in; stop searches look there first.",
    inputSchema: {
      type: "object",
      properties: { country: { type: "string", description: "A country name or ISO code." } },
      required: ["country"],
    },
  },
];

const ok = (value: unknown): ToolResult => ({ text: JSON.stringify(value, null, 2) });
const LATLON = /^-?\d{1,2}(\.\d+)?,\s*-?\d{1,3}(\.\d+)?$/;

/** A place as Transitous takes it: a 'lat,lon' pair or a stop id, with a name to show. */
export async function resolvePlace(
  planner: Transitous,
  value: string,
  country: string | undefined,
  kept: SavedStop[],
): Promise<{ name: string; place: string }> {
  if (LATLON.test(value)) return { name: value, place: value.replace(/\s/g, "") };
  const known = kept.find((s) => s.id === value || s.name.toLowerCase() === value.toLowerCase());
  if (known) return { name: known.name, place: known.id };
  // A stop id has no spaces and an underscore or colon in it (nl-OpenOV_stoparea:123); anything else is a name.
  if (!/\s/.test(value) && /[_:]/.test(value)) return { name: value, place: value };
  const [best] = await planner.stops(value, { country });
  if (!best)
    throw new ArgError(`No stop called "${value}" found${country ? ` in ${COUNTRIES[country]}` : ""}.`);
  return { name: best.name, place: best.id };
}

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

function time(args: Record<string, unknown>): Date | undefined {
  const value = str(args, "time", true);
  if (value === undefined) return undefined;
  const at = new Date(value);
  if (Number.isNaN(at.getTime()))
    throw new ArgError("time must be an ISO date and time, like 2026-12-21T08:30:00+01:00.");
  return at;
}

const stopOut = (s: Stop) => ({
  id: s.id,
  name: s.name,
  area: s.area,
  country: s.country,
  lat: s.lat,
  lon: s.lon,
});

export async function call(
  env: Env,
  caller: Caller,
  tool: string,
  args: Record<string, unknown>,
  planner = new Transitous(),
): Promise<ToolResult> {
  const store = transportStoreFor(env, caller.email);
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
        // A few more than asked, so each direction has some; the card shows up to three per direction.
        const { stop: name, tz, departures } = await planner.departures(stop.place, Math.max(count, 12));
        const next = await nextStops(planner, departures, name);
        return {
          ...ok({ stop: name, departures: departures.slice(0, count), source: SOURCES_URL }),
          widget: departuresWidget({
            stop: name,
            id: stop.place,
            tz,
            departures,
            next,
            saved: kept.some((k) => k.id === stop.place),
            now: new Date(),
          }),
        };
      }
      case "plan_journey": {
        const code = (await store.country()) ?? undefined;
        const kept = await store.stops();
        const from = await resolvePlace(planner, str(args, "from"), code, kept);
        const to = await resolvePlace(planner, str(args, "to"), code, kept);
        const journeys = await planner.plan(from.place, to.place, {
          at: time(args),
          arriveBy: args.arrive_by === true,
        });
        const first = journeys[0];
        return {
          ...ok({ from: from.name, to: to.name, journeys, source: SOURCES_URL }),
          ...(first
            ? {
                widget: journeyWidget({
                  from: from.name,
                  to: to.name,
                  fromPlace: from.place,
                  toPlace: to.place,
                  journey: first,
                }),
              }
            : {}),
        };
      }
      case "leaving_soon": {
        const stops = await store.stops();
        const each = await Promise.all(
          stops.map(async (s) => {
            try {
              return { stop: s.name, departures: (await planner.departures(s.id, 3)).departures };
            } catch {
              return { stop: s.name, error: "No times right now." };
            }
          }),
        );
        return ok({ stops: each, source: SOURCES_URL });
      }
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
        await store.saveStop({
          id: str(args, "stop_id"),
          name: str(args, "name"),
          lat: num(args, "lat"),
          lon: num(args, "lon"),
          country: code ? countryCode(code) : undefined,
        });
        return { text: `Kept ${str(args, "name")}.` };
      }
      case "remove_stop":
        return (await store.removeStop(str(args, "stop_id")))
          ? { text: "Removed." }
          : { text: "No kept stop has that id.", isError: true };
      case "save_route": {
        const code = (await store.country()) ?? undefined;
        const kept = await store.stops();
        const name = str(args, "name");
        const from = await resolvePlace(planner, str(args, "from"), code, kept);
        const to = await resolvePlace(planner, str(args, "to"), code, kept);
        await store.saveRoute({ name, from, to });
        return { text: `Saved ${name}: ${from.name} to ${to.name}.` };
      }
      case "remove_route":
        return (await store.removeRoute(str(args, "name")))
          ? { text: "Removed." }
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

/** The stop each platform's first vehicle calls at next, by trip id: one run looked up per platform, four at most. */
async function nextStops(planner: Transitous, departures: Departure[], stop: string) {
  const firsts = new Map<string, Departure>();
  for (const d of departures) {
    const way = d.quay ?? d.track ?? "";
    if (!firsts.has(way) && d.tripId) firsts.set(way, d);
  }
  const next = new Map<string, string>();
  await Promise.all(
    [...firsts.values()].slice(0, 4).map(async (d) => {
      const trip = await planner.trip(d.tripId as string).catch(() => undefined);
      const after = nextStop(trip, stop);
      if (after) next.set(d.tripId as string, after);
    }),
  );
  return next;
}
