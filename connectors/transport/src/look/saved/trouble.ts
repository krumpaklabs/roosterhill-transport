// What goes wrong on the kept routes: a ride that is cancelled or very late, and the operators' notices.
import type { RouteNow } from "../../data";
import type { Journey, Note } from "../../journeys/legs";
import { shortName } from "../../words";
import { clockOf, isLate, nameOf, ridesOf, trackOf, zone } from "../bits";

/** So late that another way may be better. */
const TROUBLE_MIN = 10;

/** "Sprinter, track 4", or "1 change, Utrecht Centraal". */
export function ridesIn(j: Journey) {
  const [first, ...more] = ridesOf(j);
  if (!first) return "On foot";
  if (more.length) {
    const where = shortName(first.to.name);
    return more.length === 1 ? `1 change, ${where}` : `${more.length} changes`;
  }
  const track = trackOf(first.mode, first.from.track);
  return track ? `${nameOf(first)}, ${track.toLowerCase()}` : nameOf(first);
}

/** The most minutes late one of its rides is. */
export const lateBy = (j: Journey) =>
  Math.max(0, ...ridesOf(j).map((l) => (isLate(l) ? (l.delayMin ?? 0) : 0)));

/** What goes wrong on a route: its notice, a ride that doesn't go, or one that is very late; and the way to take instead. */
export function troubleOf(r: RouteNow) {
  const [j] = [r.journey];
  if (!j) return undefined;
  const gone = j.legs.find((l) => l.cancelled);
  const late = ridesOf(j).find((l) => (isLate(l) ? (l.delayMin ?? 0) : 0) >= TROUBLE_MIN);
  const ride = gone ?? late;
  if (!ride) return undefined;
  const notice = ride.notes?.[0]?.title;
  const other = (r.all ?? []).find(
    (o) =>
      o !== j &&
      !o.legs.some((l) => l.cancelled) &&
      lateBy(o) < TROUBLE_MIN &&
      Date.parse(o.start) >= Date.parse(j.start) - 600_000,
  );
  const title =
    notice ??
    (gone
      ? `${nameOf(ride)} at ${clockOf(j)(ride.from.time)} is cancelled`
      : `${nameOf(ride)} is ${ride.delayMin} min late`);
  return { title, other };
}

export type Told = Note & { routes: string[]; tz?: string | undefined };

/** The operators' notices on the kept routes, each once. */
export function noticesOf(routes: RouteNow[]): Told[] {
  const all = new Map<string, Told>();
  for (const { route, journey: j } of routes)
    for (const l of j?.legs ?? [])
      for (const n of l.notes ?? []) {
        const told = all.get(n.title);
        if (told) told.routes = [...new Set([...told.routes, route.name])];
        else all.set(n.title, { ...n, routes: [route.name], tz: j ? zone(j) : undefined });
      }
  return [...all.values()];
}
