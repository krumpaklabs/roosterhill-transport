// Which ride of a journey a step is about. Each ride has two steps, getting on and getting off (`stepsOf` in follow.ts).
import type { Journey } from "./legs";

/** The rides, by their place in the journey. */
const rides = (j: Journey) => j.legs.flatMap((l, i) => (l.mode === "WALK" ? [] : [i]));

/** The rides over at a step. */
export const ridden = (j: Journey, step: number) =>
  new Set(
    rides(j)
      .slice(0, Math.floor(step / 2))
      .map((i) => j.legs[i]),
  );

/** The next ride to get on at a step, by its place in the journey. */
export const rideToBoard = (j: Journey, step: number) => rides(j)[Math.ceil(step / 2)];
