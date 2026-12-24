// What an Agent asks of journeys: one planned, one followed, and what leaves now from what the Person keeps.
import type { ToolResult } from "@roosterhill/connector";
import { ArgError, str } from "@roosterhill/connector/args";
import type { Fetch } from "@roosterhill/connector/outside";
import type { LastPlan, Travel } from "../data";
import { stepsOf } from "../follow/follow";
import { inCountry, parse, routesAt, stopBoards } from "../load";
import { type Asked, followedCard, journeyCard, noWayCard, soonCard, waysCard } from "../look/cards";
import { leads, stepCount } from "../look/follow/steps";
import { cardMap } from "../look/map/streets";
import { named } from "../look/plan/plans";
import { troubleOf } from "../look/saved/trouble";
import { type Departure, SOURCES_URL, type Transitous } from "../services/transitous";
import { kindOf } from "../stations/lines";
import { linesOf, stationPart } from "../stations/station";
import type { transportStoreFor } from "../store";
import { journeyWidget } from "../widgets";
import { clockAt, shortName } from "../words";
import { journeyKey } from "./journeys";
import type { Journey } from "./legs";
import { resolvePlace } from "./places";

export type Asking = {
  store: ReturnType<typeof transportStoreFor>;
  planner: Transitous;
  now: Date;
  /** The Person sees the new look. */
  isNew: boolean;
  /** Reads the streets under a chat card's map. */
  streets?: Fetch | undefined;
};
type Args = Record<string, unknown>;

export const ok = (value: unknown): ToolResult => ({ text: JSON.stringify(value, null, 2) });

/** A journey as the Agent reads it: without what only the pages show: the map's lines and spots, and whole notices. */
const inWords = (j: Journey) => ({
  ...j,
  legs: j.legs.map(
    ({
      shape: _shape,
      tripId: _trip,
      notes: _notes,
      from: { id: _from, ...from },
      to: { id: _to, due: _due, ...to },
      ...leg
    }) => ({
      ...leg,
      from,
      to,
      stops: leg.stops.map(({ name, time }) => ({ name, time })),
    }),
  ),
});

function time(args: Record<string, unknown>): Date | undefined {
  const value = str(args, "time", true);
  if (value === undefined) return undefined;
  const at = new Date(value);
  if (Number.isNaN(at.getTime()))
    throw new ArgError("time must be an ISO date and time, like 2026-12-21T08:30:00+01:00.");
  return at;
}

/** A place that only a code names is called as the journey calls it. */
const CODE = /^\S*[_:]\S*$|^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/;

/** From and To as asked, with how the Person travels: what a plan and following one both start with. */
async function ends({ store, planner }: Asking, args: Args) {
  const [country, stops, routes, travel] = await Promise.all([
    store.country(),
    store.stops(),
    store.routes(),
    store.memo("travel"),
  ]);
  const [a, b] = [str(args, "from"), str(args, "to")];
  const known = routes.flatMap((r) => [r.from, r.to]);
  /** "Home" is the end of a route by that name, whatever stop is called so too. */
  const placeOf = async (asked: string) =>
    known.find((e) => e.name.toLowerCase() === asked.toLowerCase()) ??
    (await resolvePlace(planner, asked, country ?? undefined, stops));
  const [from, to] = [await placeOf(a), await placeOf(b)];
  /** The Person's own name for a place: a route's end. */
  const own = (place: string) => known.find((e) => e.place === place)?.name;
  const called = (asked: string, end: typeof from, leg: string | undefined) =>
    own(end.place) ?? (CODE.test(end.name) ? (leg ?? "that place") : CODE.test(asked) ? end.name : asked);
  const names = (j: Journey | undefined): Asked => ({
    from: own(from.place) ?? a,
    to: own(to.place) ?? b,
    fromName: called(a, from, j?.legs[0]?.from.name),
    toName: called(b, to, j?.legs.at(-1)?.to.name),
  });
  const saved = routes.some((r) => r.from.place === from.place && r.to.place === to.place);
  /** An address is called what the Person calls it. */
  const label = (found: Journey[]) => {
    const { fromName, toName } = names(found[0]);
    return named(found, { name: fromName, place: from.place }, { name: toName, place: to.place });
  };
  return { country, from, to, names, saved, label, travel: parse<Travel>(travel) ?? undefined };
}

export async function planJourney(asking: Asking, args: Args): Promise<ToolResult> {
  const { from, to, names, saved, label, travel } = await ends(asking, args);
  const at = time(args);
  const journeys = label(
    await asking.planner.plan(from.place, to.place, { at, arriveBy: args.arrive_by === true, travel }),
  );
  const [first] = journeys;
  const answer = ok({ from: from.name, to: to.name, journeys: journeys.map(inWords), source: SOURCES_URL });
  if (asking.isNew) {
    if (!first) return { ...answer, card: noWayCard(names(undefined)) };
    const clock = at && clockAt(at.toISOString(), first.legs[0]?.from.tz);
    const when = clock && (args.arrive_by === true ? `there by ${clock}` : `after ${clock}`);
    const card =
      args.all === true
        ? waysCard(names(first), journeys, when)
        : journeyCard(names(first), first, saved, await cardMap(first.legs, asking.planner, asking.streets));
    return { ...answer, card };
  }
  if (!first) return answer;
  const widget = journeyWidget({
    from: from.name,
    to: to.name,
    fromPlace: from.place,
    toPlace: to.place,
    journey: first,
  });
  return { ...answer, widget };
}

/** Follows the journey that starts at `start`, else the first one now. */
export async function followJourney(asking: Asking, args: Args): Promise<ToolResult> {
  const { store, planner, now, isNew } = asking;
  const { country, from, to, names, label, travel } = await ends(asking, args);
  const start = time({ time: args.start }) ?? now;
  const journeys = label(await planner.plan(from.place, to.place, { at: start, travel }));
  const same = journeys.findIndex((j) => Date.parse(j.start) === start.getTime());
  if (args.start !== undefined && same < 0)
    throw new ArgError("No journey starts at that time any more. Plan it again with plan_journey.");
  const i = Math.max(0, same);
  const journey = journeys[i];
  if (!journey) throw new ArgError("No journey found to follow.");
  const key = journeyKey(journey, i);
  const { fromName, toName } = names(journey);
  // The page shows the same journey, and can save it as a route.
  const plan: LastPlan = {
    from: fromName,
    to: toName,
    fromPlace: from.place,
    toPlace: to.place,
    ...(country ? { country } : {}),
    when: "0",
    journeys,
  };
  const draft = {
    from: { name: fromName, place: from.place },
    to: { name: toName, place: to.place },
    when: "0",
    ...(country ? { country } : {}),
  };
  await store.setMemo("plan", JSON.stringify(plan));
  await store.setMemo("draft", JSON.stringify(draft));
  // The older page has no step for leaving for the stop.
  const lead = isNew && leads(journey);
  await store.follow({
    key,
    journey,
    ...(country ? { country } : {}),
    ...(lead ? { lead } : {}),
    start: fromName,
    step: 0,
    last: (lead ? stepCount(journey) : stepsOf(journey).length) - 1,
    at: now.getTime(),
  });
  return {
    ...ok({ following: inWords(journey), page: "https://roosterhill.app/c/transport", source: SOURCES_URL }),
    ...(isNew
      ? { card: followedCard(names(journey), journey) }
      : {
          widget: journeyWidget({
            from: from.name,
            to: to.name,
            fromPlace: from.place,
            toPlace: to.place,
            journey,
          }),
        }),
  };
}

/** What leaves from every kept stop, and how the kept routes run. */
export async function leavingSoon({ store, planner, now, isNew }: Asking): Promise<ToolResult> {
  const { country, recent, stops, routes, memos } = await store.kept();
  const lost: string[] = [];
  const travel = parse<Travel>(memos.travel ?? null) ?? undefined;
  const mine = routes.filter((r) => inCountry({ country: r.country, id: r.from.place }, country, recent));
  const [each, ways] = await Promise.all([
    Promise.all(
      stops.map(async (s) => (await stopBoards(planner, [s], { first: isNew }, (x) => lost.push(x)))[0]),
    ),
    routesAt(planner, mine, { now, travel }, () => undefined),
  ]);
  const boards = each.filter((b) => b !== undefined);
  const answer = ok({
    stops: stops.map((s, i) => {
      const board = each[i];
      return board
        ? { stop: s.name, departures: soonest(board.departures, 3) }
        : { stop: s.name, error: "No times right now." };
    }),
    routes: ways.map((r) => ({
      route: r.route.name,
      from: r.route.from.name,
      to: r.route.to.name,
      ...(r.journey ? { now: inWords(r.journey) } : { error: "No journey found now." }),
      ...(troubleOf(r) ? { trouble: troubleOf(r)?.title } : {}),
    })),
    source: SOURCES_URL,
  });
  if (isNew) return { ...answer, card: soonCard(boards, ways, stops.length, now) };
  const parts = boards.map((b) =>
    stationPart({
      id: b.stop.id,
      name: shortName(b.stop.name),
      tz: b.tz,
      lines: linesOf(b.departures, now),
      now,
      perWay: 2,
      ways: 2,
      empty: "Nothing leaves from here soon.",
    }),
  );
  if (!parts.length) return answer;
  return {
    ...answer,
    widget: {
      title: "Your stops",
      plain: true,
      parts,
      buttons: [{ label: "Open Transport", main: true, href: "/c/transport" }],
    },
  };
}

/** The next `count` departures, and at least two of every kind: a station's many buses never hide its trains. */
export function soonest(departures: Departure[], count: number): Departure[] {
  const perKind = new Map<string, number>();
  return departures
    .filter((d, i) => {
      const n = perKind.get(kindOf(d.mode)) ?? 0;
      perKind.set(kindOf(d.mode), n + 1);
      return i < count || n < 2;
    })
    .map(({ onward: _, ...d }) => d);
}
