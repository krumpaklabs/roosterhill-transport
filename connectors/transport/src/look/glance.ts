// How Transport stands, for its tile in All. Asked each time All opens, so it asks only the Person's own store.
import type { Glance } from "@roosterhill/connector";
import { endOf, over } from "../follow/follow";
import { many, say } from "../words/words";
import { clockOf, PAGE } from "./bits";
import { readKept, type Store } from "./read";

export async function glanceOf(store: Store, now = new Date()): Promise<Glance> {
  const { follow, stops, destinations } = await readKept(store, now);
  const add = { label: say("Add a stop"), icon: "plus", href: `${PAGE}#add-stop` };
  if (follow && !over(follow, now)) {
    const j = follow.ran ?? follow.journey;
    return {
      says: say("To {end}, there at {clock}", { end: endOf(j), clock: clockOf(j)(j.end) }),
      does: [{ label: say("Continue the journey"), icon: "play", href: PAGE }],
    };
  }
  const kept = [
    stops.length && many(stops.length, "{n} stop", "{n} stops"),
    destinations.length && many(destinations.length, "{n} destination", "{n} destinations"),
  ];
  return {
    says: kept.filter(Boolean).join(", ") || say("No stops yet"),
    does: [{ label: say("Plan a journey"), icon: "search", href: PAGE }, ...(stops.length ? [] : [add])],
  };
}
