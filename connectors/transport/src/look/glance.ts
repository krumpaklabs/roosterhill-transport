// How Transport stands, for its tile in All. Asked each time All opens, so it asks only the Person's own store.
import type { Glance } from "@roosterhill/connector";
import { endOf, over } from "../follow/follow";
import { clockOf, PAGE } from "./bits";
import { readKept, type Store } from "./read";

export async function glanceOf(store: Store, now = new Date()): Promise<Glance> {
  const { follow, stops, routes } = await readKept(store, now);
  const add = { label: "Add a stop", icon: "plus", href: `${PAGE}#add-stop` };
  if (follow && !over(follow, now)) {
    const j = follow.ran ?? follow.journey;
    return {
      says: `To ${endOf(j)}, there ${clockOf(j)(j.end)}`,
      does: [{ label: "Continue the journey", icon: "play", href: PAGE }],
    };
  }
  const count = (n: number, what: string) => (n === 1 ? `1 ${what}` : `${n} ${what}s`);
  const kept = [stops.length && count(stops.length, "stop"), routes.length && count(routes.length, "route")];
  return {
    says: kept.filter(Boolean).join(", ") || "No stops yet",
    does: [{ label: "Plan a journey", icon: "search", href: PAGE }, ...(stops.length ? [] : [add])],
  };
}
