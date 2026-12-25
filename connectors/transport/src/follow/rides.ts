// Which ride of a journey a step is about. Each ride has two steps, getting on and getting off (`stepsFor` in look/follow/steps.ts).
import type { Following } from "../data";
import type { Journey, Leg } from "../journeys/legs";

/** The step among the rides' own: one that starts with leaving for the stop counts one more. */
export const rideStep = (f: Pick<Following, "step" | "lead">) => Math.max(0, f.step - (f.lead ? 1 : 0));

/** The rides, by their place in the journey. */
export const rides = (j: Journey) => j.legs.flatMap((l, i) => (l.mode === "WALK" ? [] : [i]));

/** Whether `ran` is this journey as it ran, not the one before another ride was taken in it (follow-take). */
export const sameRides = (j: Journey, ran: Journey) =>
  j.legs.length === ran.legs.length && j.legs.every((l, i) => l.tripId === ran.legs[i]?.tripId);

/** The rides over at a step. */
export const ridden = (j: Journey, step: number) =>
  new Set(
    rides(j)
      .slice(0, Math.floor(step / 2))
      .map((i) => j.legs[i]),
  );

/** The next ride to get on at a step, by its place in the journey. */
export const rideToBoard = (j: Journey, step: number) => rides(j)[Math.ceil(step / 2)];

/** The steps of ride `k` (0 for the first): getting on it, and off it. */
export const stepOn = (k: number) => 2 * k;
export const stepOff = (k: number) => 2 * k + 1;

/**
 * The step a journey is at by the clock: on each ride once it has left, off it once it has arrived. For notifications,
 * while nobody presses Next with the phone away; the Person's own step counts when it is further. A ride that is
 * cancelled, or left before the one before it arrived, is one the Person isn't on: there the clock stops.
 */
export function stepNow(j: Journey, step: number, now: Date): number {
  const t = now.getTime();
  let by = 0;
  let there = Number.NEGATIVE_INFINITY;
  for (const [k, i] of rides(j).entries()) {
    const l = j.legs[i] as Leg;
    const [leaves, arrives] = [Date.parse(l.from.time), Date.parse(l.to.time)];
    if (step < stepOff(k) && (l.cancelled || there > leaves || leaves > t)) break;
    by = stepOff(k);
    if (arrives > t) break;
    by = stepOn(k + 1);
    there = arrives;
  }
  return Math.max(step, by);
}
