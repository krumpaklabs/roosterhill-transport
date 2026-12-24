// A journey followed step by step (boards TransportFollow): what to do next at every point of it, and its times as the
// vehicles run now. The browser moves from step to step (kit/follow), so each one says all it needs.
import type { FollowMark, FollowStep, PlanFollow } from "@roosterhill/connector";
import type { Following, PageData } from "../data";
import { type Journey, type Leg, type LegStop, minutesBetween, spotOf } from "../journeys/legs";
import type { Transitous } from "../services/transitous";
import { badge, lineColour, RAIL, rideTitle } from "../stations/lines";
import { metres } from "../stations/same-station";
import { clockAt, duration, shortName, transfers } from "../words";
import { nextOne } from "./next-one";
import { ridden, rideStep } from "./rides";

/** The window with every stop of the journey followed. */
export const FOLLOWING = "following";

/** How long after it arrives a journey nobody ended is still shown. */
const FORGOTTEN_MS = 3 * 3_600_000;
/** How far apart two stops by the same name are one stop of a vehicle's run. */
const SAME_METRES = 300;
/** A step is over by the Person's location only this close to its time: a journey can pass its end earlier on. */
const EARLY_MS = 3 * 60_000;

export const over = (f: Pick<Following, "journey">, now: Date) =>
  now.getTime() - Date.parse(f.journey.end) > FORGOTTEN_MS;

const walks = (l: Leg | undefined) => l?.mode === "WALK";
const plus = (iso: string, minutes: number) =>
  new Date(Date.parse(iso) + minutes * 60_000).toISOString().replace(".000Z", "Z");

/** A stop's name without its town and the side of the station it is on ("Station Zuid WTC-zijde"). */
export const called = (name: string) => shortName(name).replace(/ \S+-?zijde$/i, "");

/** Where the journey ends, by its own name. */
export const endOf = (j: Journey) => called(j.legs.at(-1)?.to.name ?? "");

/**
 * The journey with the times its vehicles have now: the run of each ride not over yet is looked up, walks follow the
 * ride before them. A ride that is over, or whose run can't be found, keeps the times it had last (`ran`), else its own.
 */
/** The most minutes to spare before a first ride that are kept as planned. */
const SPARE = 5;

export async function liveJourney(
  planner: Pick<Transitous, "trip">,
  f: Pick<Following, "journey" | "step" | "lead" | "ran">,
): Promise<Journey> {
  const { journey: j, ran } = f;
  const done = ridden(j, rideStep(f));
  const runs = await Promise.all(
    j.legs.map((l) => (l.tripId && !done.has(l) ? planner.trip(l.tripId).catch(() => undefined) : undefined)),
  );
  const legs = j.legs.map((l, i) => {
    const run = runs[i]?.legs[0];
    return run ? onRun(l, run) : (ran?.legs[i] ?? l);
  });
  legs.forEach((l, i) => {
    if (!walks(l)) return;
    const before = legs[i - 1];
    const after = legs[i + 1];
    // The minute or so to spare that the journey was planned with stays: every page then says the same time to leave.
    const spare = f.lead ? (minutesBetween(l.to.time, j.legs[i + 1]?.from.time ?? "") ?? 0) : 0;
    const ahead = l.minutes + (spare > 0 && spare <= SPARE ? spare : 0);
    const start = before ? before.to.time : after ? plus(after.from.time, -ahead) : l.from.time;
    legs[i] = {
      ...l,
      from: { ...l.from, time: start },
      to: { ...l.to, time: plus(start, l.minutes), track: after?.from.track ?? l.to.track },
    };
  });
  const start = legs[0]?.from.time ?? j.start;
  const end = legs.at(-1)?.to.time ?? j.end;
  return { ...j, legs, start, end, minutes: minutesBetween(start, end) ?? j.minutes };
}

/** A ride with the times and platforms of its vehicle's whole run. */
function onRun(l: Leg, run: Leg): Leg {
  const calls: LegStop[] = [
    { ...run.from, at: spotOf(run.from) },
    ...run.stops,
    { ...run.to, at: spotOf(run.to), arrives: run.to.time },
  ];
  /** Where the run calls at a stop, after call `i`: by its id, else by its name (another platform has another id). */
  const find = (p: Leg["from"] | Leg["to"], i: number) => {
    const at = spotOf(p);
    const known = p.id ? calls.findIndex((c, k) => k > i && c.id === p.id) : -1;
    if (known >= 0) return known;
    return calls.findIndex(
      (c, k) => k > i && c.name === p.name && (!at || !c.at || metres(at, c.at) < SAME_METRES),
    );
  };
  const on = find(l.from, -1);
  const off = on < 0 ? -1 : find(l.to, on);
  const [first, last] = [calls[on], calls[off]];
  if (!first || !last) return l;
  const due = plus(l.from.time, -(l.delayMin ?? 0));
  const arrives = last.arrives ?? last.time;
  return {
    ...l,
    from: { ...l.from, time: first.time, track: first.track ?? l.from.track },
    to: { ...l.to, time: arrives, track: last.track ?? l.to.track },
    stops: calls.slice(on + 1, off),
    minutes: minutesBetween(first.time, arrives) ?? l.minutes,
    live: run.live,
    delayMin: run.live ? minutesBetween(due, first.time) : undefined,
    cancelled: l.cancelled || run.cancelled,
  };
}

export const nameOf = (l: Leg) => rideTitle(l.mode, l.line, undefined);
const markOf = (l: Leg): FollowMark =>
  walks(l) ? "walk" : { label: badge(l.line), line: lineColour(l.mode, l.color, l.textColor, l.line) };
export const platform = (l: Leg) =>
  l.from.track ? `${RAIL.test(l.mode) ? "track" : "platform"} ${l.from.track}` : undefined;
const from = (l: Leg) => (platform(l) ? `${nameOf(l)} from ${platform(l)}` : `${nameOf(l)} leaves`);
const early = (iso: string) => plus(iso, -EARLY_MS / 60_000);

/** Every step: getting on and off each ride, a walk to the end, and having arrived. */
export function stepsOf(j: Journey, next: Following["next"] = [], now = new Date()): FollowStep[] {
  const tz = j.legs[0]?.from.tz;
  const clock = (iso: string) => clockAt(iso, tz);
  const { legs } = j;
  const last = legs.at(-1);
  if (!last) return [];
  const end = { mark: "end" as const, text: endOf(j), time: clock(j.end) };
  /** What comes after leg `i`: the way to the next ride, each ride after it, and the end. */
  const ahead = (i: number, onBoard: boolean): FollowStep["ahead"] => {
    const rows: FollowStep["ahead"] = [];
    const rides = legs.slice(i + 1).filter((l) => !walks(l));
    const [next] = rides;
    const here = legs[i] as Leg;
    const walk = walks(legs[i + 1]) ? (legs[i + 1] as Leg) : undefined;
    if (next && !onBoard)
      rows.push({ mark: "walk", text: `Change at ${called(here.to.name)}`, time: clock(here.to.time) });
    else if (next && walk)
      rows.push({
        mark: "walk",
        text: `Walk to ${platform(next) ?? called(next.from.name)}, ${Math.max(1, walk.minutes)} min`,
        time: clock(here.to.time),
      });
    rides.forEach((l, k) => {
      const told = onBoard && k === 0 && walk;
      const text = told ? rideTitle(l.mode, l.line, l.headsign && shortName(l.headsign)) : from(l);
      rows.push({ mark: markOf(l), text, time: clock(l.from.time) });
    });
    if (!next && walk)
      rows.push({ mark: "walk", text: `Walk ${Math.max(1, walk.minutes)} min`, time: clock(walk.from.time) });
    // Getting off at the end says so itself.
    if (next || walk || !onBoard) rows.push(end);
    return rows;
  };

  const lastRide = legs.findLast((l) => !walks(l));
  const late = (lastRide?.live && minutesBetween(lastRide.to.due, lastRide.to.time)) || 0;
  const arrive = `Arrive ${end.time}${lastRide?.live ? (late > 0 ? ` · ${late} min late` : " · on time") : ""}`;
  /** Under the title, from leg `i` on: a ride that doesn't go or a change too short, else when one arrives. */
  const sub = (i: number, onBoard: boolean): Pick<FollowStep, "sub" | "warn"> => {
    const gone = legs.find((l, k) => l.cancelled && (onBoard ? k > i : k >= i));
    if (gone) return { sub: `${nameOf(gone)} at ${clock(gone.from.time)} is cancelled`, warn: true };
    let there: string | undefined;
    for (const l of legs.slice(i)) {
      if (!walks(l) && there && Date.parse(there) > Date.parse(l.from.time))
        return { sub: `You may miss ${nameOf(l)} at ${clock(l.from.time)}`, warn: true };
      there = l.to.time;
    }
    return { sub: arrive };
  };

  const steps: FollowStep[] = [];
  legs.forEach((l, i) => {
    if (walks(l)) return;
    const before = legs[i - 1];
    const walk = walks(before) ? `${Math.max(1, (before as Leg).minutes)} min walk` : undefined;
    const [on, off] = [spotOf(l.from), spotOf(l.to)];
    const way = [on, ...l.stops.map((x) => x.at), off].filter((x) => x !== undefined);
    const later = nextOne(next, i, l, now);
    steps.push({
      ...sub(i, false),
      mark: markOf(l),
      title: from(l),
      detail: `${walk ?? `From ${called(l.from.name)}`} · ${clock(l.from.time)}`,
      until: l.from.time,
      ...(later
        ? {
            next: {
              mark: markOf(later.ride),
              title: "Next one",
              detail: `${clock(later.ride.from.time)} · arrive ${clock(later.arrives)}`,
              until: later.ride.from.time,
            },
          }
        : {}),
      ahead: ahead(i, false),
      ...(on && way.length > 1 ? { over: { at: on, from: plus(l.from.time, -1), way } } : {}),
    });
    steps.push({
      ...sub(i, true),
      mark: markOf(l),
      title: `Get off at ${called(l.to.name)}`,
      detail: clock(l.to.time),
      until: l.to.time,
      calls: [...l.stops.map((x) => x.arrives ?? x.time), l.to.time],
      ahead: ahead(i, true),
      ...(off ? { over: { at: off, from: early(l.to.time) } } : {}),
    });
  });
  if (walks(last)) {
    const at = spotOf(last.to);
    steps.push({
      sub: arrive,
      mark: "walk",
      title: `Walk to ${endOf(j)}`,
      detail: `${Math.max(1, last.minutes)} min walk · ${end.time}`,
      until: last.to.time,
      ahead: [],
      ...(at ? { over: { at, from: last.from.time } } : {}),
    });
  }
  steps.push({
    sub: end.time,
    mark: "end",
    title: "You have arrived",
    detail: `${duration(j.minutes)} · ${transfers(j)}`,
    ahead: [],
  });
  return steps;
}

/** The journey followed, as the panel over the map takes it. */
export function followed(f: Following, now: Date, notify?: PageData["notify"]): PlanFollow {
  const steps = stepsOf(f.journey, f.next, now);
  return {
    key: f.key,
    title: `To ${endOf(f.journey)}`,
    step: Math.min(f.step, steps.length - 1),
    at: f.at,
    action: "follow-step",
    stop: "follow-stop",
    // A walk alone has nothing to tell of.
    ...(notify && f.journey.legs.some((l) => !walks(l))
      ? { notify: { ...notify, action: "follow-notify", subscribe: "push-subscribe" } }
      : {}),
    all: `#${FOLLOWING}`,
    steps,
  };
}
