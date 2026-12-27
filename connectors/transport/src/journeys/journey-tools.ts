// What an Agent asks of journeys: one planned, one followed, and what leaves now from what the Person keeps.
import type { ToolResult } from "@roosterhill/connector";
import { ArgError, str } from "@roosterhill/connector/args";
import type { Fetch } from "@roosterhill/connector/outside";
import type { LastPlan, Travel } from "../data";
import { elsewhere, inCountry, MAX_STOPS, MAX_WAYS, parse, stopBoards, waysThere } from "../load";
import { type Asked, followedCard, journeyCard, noWayCard, soonCard, waysCard } from "../look/cards";
import { leads, stepCount } from "../look/follow/steps";
import { cardMap } from "../look/map/streets";
import { named } from "../look/plan/plans";
import { troubleOf } from "../look/saved/trouble";
import { type Departure, SOURCES_URL, type Transitous } from "../services/transitous";
import { kindOf } from "../stations/lines";
import type { transportStoreFor } from "../store";
import { say } from "../words/words";
import { clockAt, endAt, isSpot, spotIn } from "../words/written";
import type { Journey } from "./legs";
import { journeyKey } from "./legs";
import { resolvePlace } from "./places";

export type Asking = {
  store: ReturnType<typeof transportStoreFor>;
  planner: Transitous;
  now: Date;
  /** Reads the streets under a chat card's map. */
  streets?: Fetch | undefined;
};
type Args = Record<string, unknown>;

/** Counts a journey an assistant is about to plan; past the Person's share of a day it says so. */
async function share({ store, now }: Asking) {
  if (!(await store.mayPlan(1, now.getTime())))
    throw new ArgError(
      "That's as many journeys as an assistant plans in a day. The Transport page still plans, and tomorrow this does too.",
    );
}

export const ok = (value: unknown): ToolResult => ({ text: JSON.stringify(value) });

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
  const [country, stops, destinations, travel] = await Promise.all([
    store.country(),
    store.stops(),
    store.destinations(),
    store.memo("travel"),
  ]);
  const [a, b] = [str(args, "from"), str(args, "to")];
  /** Their destinations of the country they are in first; an address goes by their own name for it. */
  const known = [
    ...destinations.filter((d) => d.country === country),
    ...destinations.filter((d) => d.country !== country),
  ].map((d) => ({ called: d.name, ...endAt(d) }));
  /** "Home" is the destination by that name, whatever stop is called so too. */
  const placeOf = async (asked: string) =>
    known.find((e) => e.called.toLowerCase() === asked.toLowerCase()) ??
    (await resolvePlace(planner, asked, country ?? undefined, stops));
  const [from, to] = [await placeOf(a), await placeOf(b)];
  /** The Person's own name for a place: a destination. */
  const own = (place: string) => known.find((e) => e.place === place)?.name;
  const called = (asked: string, end: typeof from, leg: string | undefined) =>
    own(end.place) ??
    (CODE.test(end.name) ? (leg ?? say("that place")) : CODE.test(asked) ? end.name : asked);
  const names = (j: Journey | undefined): Asked => ({
    from: own(from.place) ?? a,
    to: own(to.place) ?? b,
    fromName: called(a, from, j?.legs[0]?.from.name),
    toName: called(b, to, j?.legs.at(-1)?.to.name),
  });
  const saved = known.some((d) => d.place === to.place);
  /** An address is called what the Person calls it. */
  const label = (found: Journey[]) => {
    const { fromName, toName } = names(found[0]);
    return named(found, { name: fromName, place: from.place }, { name: toName, place: to.place });
  };
  /** A spot nobody gave a name is most likely where the Person is. */
  const spots = [
    { asked: a, place: from.place },
    { asked: b, place: to.place },
  ].flatMap(({ asked, place }) => (CODE.test(asked) && isSpot(place) && !own(place) ? [place] : []));
  return { country, from, to, spots, names, saved, label, travel: parse<Travel>(travel) ?? undefined };
}

export async function planJourney(asking: Asking, args: Args): Promise<ToolResult> {
  const { from, to, names, saved, label, travel } = await ends(asking, args);
  const at = time(args);
  await share(asking);
  const journeys = label(
    await asking.planner.plan(from.place, to.place, { at, arriveBy: args.arrive_by === true, travel }),
  );
  const [first] = journeys;
  const answer = ok({ from: from.name, to: to.name, journeys: journeys.map(inWords), source: SOURCES_URL });
  if (!first) return { ...answer, card: noWayCard(names(undefined)) };
  const clock = at && clockAt(at.toISOString(), first.legs[0]?.from.tz);
  const when =
    clock && (args.arrive_by === true ? say("there by {clock}", { clock }) : say("after {clock}", { clock }));
  const card =
    args.all === true
      ? waysCard(names(first), journeys, when)
      : journeyCard(names(first), first, saved, await cardMap(first.legs, asking.planner, asking.streets));
  return { ...answer, card };
}

/** Follows the journey that starts at `start`, else the first one now. */
export async function followJourney(asking: Asking, args: Args): Promise<ToolResult> {
  const { store, planner, now } = asking;
  const { country, from, to, spots, names, label, travel } = await ends(asking, args);
  const start = time({ time: args.start }) ?? now;
  await share(asking);
  const journeys = label(await planner.plan(from.place, to.place, { at: start, travel }));
  const same = journeys.findIndex((j) => Date.parse(j.start) === start.getTime());
  if (args.start !== undefined && same < 0)
    throw new ArgError("No journey starts at that time any more. Plan it again with plan_journey.");
  const i = Math.max(0, same);
  const journey = journeys[i];
  if (!journey) throw new ArgError("No journey found to follow.");
  const key = journeyKey(journey, i);
  const { fromName, toName } = names(journey);
  // The page shows the same journey, and can save where it goes.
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
  await store.setMemo("plan", JSON.stringify(plan), spots);
  await store.setMemo("draft", JSON.stringify(draft), spots);
  const lead = leads(journey);
  await store.follow({
    key,
    journey,
    ...(country ? { country } : {}),
    ...(lead ? { lead } : {}),
    start: fromName,
    step: 0,
    last: stepCount(journey) - 1,
    at: now.getTime(),
  });
  return {
    ...ok({ following: inWords(journey), page: "https://roosterhill.app/c/transport", source: SOURCES_URL }),
    card: followedCard(names(journey), journey),
  };
}

/** What leaves from the kept stops of the country they are in, and from where they are the way to each destination there. */
export async function leavingSoon(asking: Asking, args: Args): Promise<ToolResult> {
  const { store, planner, now } = asking;
  const { country, recent, stops: all, destinations, memos } = await store.kept();
  // Those of the country they are in, as on the page.
  const stops = all.filter((s) => inCountry(s, country, recent)).slice(0, MAX_STOPS);
  const there = destinations.filter((d) =>
    inCountry({ country: d.country, id: d.to.place }, country, recent),
  );
  const travel = parse<Travel>(memos.travel ?? null) ?? undefined;
  const asked = str(args, "from", true);
  const from =
    asked === undefined
      ? undefined
      : (there.find((d) => d.name.toLowerCase() === asked.toLowerCase())?.to ??
        (await resolvePlace(planner, asked, country ?? undefined, stops)));
  const mine = from
    ? elsewhere(there, spotIn(from.place) ?? from.at)
        .filter((d) => d.to.place !== from.place)
        .slice(0, MAX_WAYS)
    : [];
  const may = !mine.length || (await store.mayPlan(mine.length, now.getTime()));
  const [boards, ways] = await Promise.all([
    stopBoards(planner, stops, { first: true }, () => undefined),
    from && may ? waysThere(planner, from.place, mine, { now, travel }, () => undefined) : [],
  ]);
  const note = !may
    ? "No more journeys are looked up for an assistant today. The Transport page still does."
    : !from && there.length
      ? "Give from, where the Person is, for the way to each of their destinations."
      : undefined;
  const answer = ok({
    stops: stops.map((s) => {
      const board = boards.find((b) => b.stop.id === s.id);
      return board
        ? {
            stop: s.name,
            departures: soonest(board.departures, 3),
            ...(board.savedAt ? { savedAt: board.savedAt } : {}),
          }
        : { stop: s.name, error: "No times right now." };
    }),
    destinations: ways.map((w) => ({
      destination: w.to.name,
      place: w.to.to.name,
      ...(w.journey ? { now: inWords(w.journey) } : { error: "No journey found now." }),
      ...(troubleOf(w) ? { trouble: troubleOf(w) } : {}),
    })),
    ...(note ? { note } : {}),
    source: SOURCES_URL,
  });
  return { ...answer, card: soonCard(boards, ways, stops.length, now) };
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
