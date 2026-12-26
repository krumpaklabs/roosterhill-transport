import type { Following } from "../data";
import { type Journey, type Leg, type LegStop, minutesBetween, spotOf } from "../journeys/legs";
import type { Transitous } from "../services/transitous";
import { RAIL, rideTitle } from "../stations/lines";
import { metres } from "../stations/same-station";
import { say } from "../words/words";
import { shortName } from "../words/written";
import { ridden, rideStep } from "./rides";

/** How long after it arrives a journey nobody ended is still shown. */
export const FORGOTTEN_MS = 3 * 3_600_000;
/** How far apart two stops by the same name are one stop of a vehicle's run. */
const SAME_METRES = 300;

export const over = (f: Pick<Following, "journey">, now: Date) =>
  now.getTime() - Date.parse(f.journey.end) > FORGOTTEN_MS;

const walks = (l: Leg | undefined) => l?.mode === "WALK";
const plus = (iso: string, minutes: number) =>
  new Date(Date.parse(iso) + minutes * 60_000).toISOString().replace(".000Z", "Z");

/** A stop's name without its town and the side of the station it is on ("Station Zuid WTC-zijde"). */
export const called = (name: string) => shortName(name).replace(/ \S+-?zijde$/i, "");

/** Where the journey ends, by its own name. */
export const endOf = (j: Journey) => called(j.legs.at(-1)?.to.name ?? "");

/** The most minutes to spare before a first ride that are kept as planned. */
const SPARE = 5;

/**
 * The journey with the times its vehicles have now: the run of each ride not over yet is looked up, walks follow the
 * ride before them. A ride that is over, or whose run can't be found, keeps the times it had last (`ran`), else its own.
 */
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
export const platform = (l: Leg) =>
  l.from.track
    ? RAIL.test(l.mode)
      ? say("track {track}", { track: l.from.track })
      : say("platform {track}", { track: l.from.track })
    : undefined;
