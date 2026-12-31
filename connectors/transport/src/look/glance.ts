// How Transport stands, for its line in All: the journey followed or planned, else nothing. Asked each time All opens, so
// it asks only the Person's own store.
import type { Glance } from "@roosterhill/connector";
import { endOf } from "../follow/follow";
import type { Journey } from "../journeys/legs";
import { say } from "../words/words";
import { clockOf, PAGE } from "./bits";
import { nextOf, ridesSay } from "./home";
import { dayOf } from "./plan/day-words";
import { readKept, type Store } from "./read";

const saysOf = (j: Journey, now: Date): string =>
  Date.parse(j.start) <= now.getTime()
    ? say("To {end}, there at {clock}", { end: endOf(j), clock: clockOf(j)(j.end) })
    : [dayOf(j, now), ridesSay(j)].filter(Boolean).join(", ");

export async function glanceOf(store: Store, now = new Date()): Promise<Glance> {
  const kept = await readKept(store, now);
  const next = nextOf(kept, now);
  const add = { label: say("Add a stop"), icon: "plus", href: `${PAGE}#add-stop` };
  return {
    ...(next ? { says: saysOf(next.journey, now) } : {}),
    does: next?.follows
      ? [{ label: say("Continue the journey"), icon: "play", href: PAGE }]
      : [{ label: say("Plan a journey"), icon: "search", href: PAGE }, ...(kept.stops.length ? [] : [add])],
  };
}
