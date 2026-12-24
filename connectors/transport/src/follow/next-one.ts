// At a stop: the next possible way on after the ride followed (board TransportFollowStop), should the Person miss it or
// let it go.
import type { Following, Travel } from "../data";
import { type Journey, type Leg, spotOf } from "../journeys/legs";
import { sameStation } from "../stations/same-station";
import { rideStep, rideToBoard } from "./rides";

export type WayOn = { ride: Leg; arrives: string };

/** The ways on after one ride (`leg`, its place in the journey), as they were planned last (`asked`, ms). */
export type NextOnes = { leg: number; asked: number; found: WayOn[] };

/** How long they stay as they are: planning is what Transitous counts, and the page is drawn every minute. */
const KEPT_MS = 5 * 60_000;
const MINUTE = 60_000;

/** A stop as the planner is asked for it: its id, else its place. */
const asked = (p: Leg["from"] | Leg["to"]) => {
  const at = spotOf(p);
  return p.id ?? (at && `${at.lat},${at.lon}`);
};
const oneStation = (a: Leg["from"], b: Leg["from"]) => {
  const [x, y] = [spotOf(a), spotOf(b)];
  return !x || !y || sameStation({ name: a.name, at: x }, { name: b.name, at: y });
};

type Planner = {
  plan(from: string, to: string, opts: { at: Date; travel?: Travel | undefined }): Promise<Journey[]>;
};

/**
 * The ways on after each ride there was a step for, those after the next ride to get on planned again when they are old
 * or have all left. A plan that failed counts too, so an outage brings no more questions.
 */
export async function nextOnes(
  planner: Planner,
  f: Following,
  now: Date,
  travel?: Travel,
): Promise<NextOnes[]> {
  const all = f.next ?? [];
  const leg = rideToBoard(f.journey, rideStep(f));
  const { legs } = f.ran ?? f.journey;
  const ride = leg === undefined ? undefined : legs[leg];
  const last = legs.at(-1);
  const [from, to] = [ride && asked(ride.from), last && asked(last.to)];
  if (leg === undefined || !ride || !from || !to) return all;
  const had = all.find((n) => n.leg === leg);
  const gone = had?.found.length && had.found.every((w) => Date.parse(w.ride.from.time) < now.getTime());
  if (had && !gone && now.getTime() - had.asked < KEPT_MS) return all;
  // From when it was due: one that leaves before a late ride does may be there sooner.
  const due = Date.parse(ride.from.time) - Math.max(0, ride.delayMin ?? 0) * MINUTE;
  const at = new Date(Math.max(due, now.getTime()) + MINUTE);
  const journeys = await planner.plan(from, to, { at, travel }).catch(() => undefined);
  const found = journeys?.flatMap((j): WayOn[] => {
    const first = j.legs.find((l) => l.mode !== "WALK");
    if (!first || j.legs.some((l) => l.cancelled) || !oneStation(ride.from, first.from)) return [];
    // Its way and its stops aren't shown.
    return [{ ride: { ...first, stops: [], shape: undefined, alerts: [] }, arrives: j.end }];
  });
  return [
    ...all.filter((n) => n !== had),
    { leg, asked: now.getTime(), found: found ?? (gone ? [] : (had?.found ?? [])) },
  ];
}

/** Those that leave after the ride as it runs now, and haven't left, the soonest first. */
export function laterOnes(next: NextOnes[], leg: number, ride: Leg, now: Date): WayOn[] {
  const time = (l: Leg) => Date.parse(l.from.time);
  return (next.find((n) => n.leg === leg)?.found ?? [])
    .filter((w) => time(w.ride) > time(ride) && time(w.ride) >= now.getTime())
    .filter((w) => !ride.tripId || w.ride.tripId !== ride.tripId)
    .sort((a, b) => time(a.ride) - time(b.ride));
}

/** The first of them. */
export const nextOne = (...asked: Parameters<typeof laterOnes>): WayOn | undefined => laterOnes(...asked)[0];
