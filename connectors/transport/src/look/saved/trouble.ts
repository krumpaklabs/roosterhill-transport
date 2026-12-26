// What goes wrong on the kept routes: a ride that is cancelled or very late, and the operators' notices.
import type { Checked, RouteNotice, RouteNow } from "../../data";
import type { Journey } from "../../journeys/legs";
import { many, say } from "../../words/words";
import { shortName } from "../../words/written";
import { clockOf, isLate, nameOf, ridesOf, trackOf, zone } from "../bits";

/** So late that another way may be better. */
const TROUBLE_MIN = 10;

/** "Sprinter, track 4", or "1 change, Utrecht Centraal". */
export function ridesIn(j: Journey) {
  const [first, ...more] = ridesOf(j);
  if (!first) return say("On foot");
  if (more.length) {
    const where = shortName(first.to.name);
    return more.length === 1
      ? say("1 change, {where}", { where })
      : many(more.length, "{n} change", "{n} changes");
  }
  const track = trackOf(first.mode, first.from.track);
  return track ? `${nameOf(first)}, ${track.toLowerCase()}` : nameOf(first);
}

/** The most minutes late one of its rides is. */
const lateBy = (j: Journey) => Math.max(0, ...ridesOf(j).map((l) => (isLate(l) ? (l.delayMin ?? 0) : 0)));

/** What goes wrong on a route: its notice, a ride that doesn't go, or one that is very late. */
export function troubleOf({ journey: j }: RouteNow): string | undefined {
  if (!j) return undefined;
  const gone = j.legs.find((l) => l.cancelled);
  const late = ridesOf(j).find((l) => (isLate(l) ? (l.delayMin ?? 0) : 0) >= TROUBLE_MIN);
  const ride = gone ?? late;
  if (!ride) return undefined;
  const notice = ride.notes?.[0]?.title;
  return (
    notice ??
    (gone
      ? say("{name} at {clock} is cancelled", { name: nameOf(ride), clock: clockOf(j)(ride.from.time) })
      : say("{name} is {n} min late", { name: nameOf(ride), n: ride.delayMin ?? 0 }))
  );
}

/** The operators' notices on the kept routes, each once. */
function noticesOf(routes: RouteNow[]): RouteNotice[] {
  const all = new Map<string, RouteNotice>();
  for (const { route, journey: j } of routes)
    for (const l of j?.legs ?? [])
      for (const n of l.notes ?? []) {
        const told = all.get(n.title);
        if (told) told.routes = [...new Set([...told.routes, route.name])];
        else all.set(n.title, { ...n, routes: [route.name], tz: j ? zone(j) : undefined });
      }
  return [...all.values()];
}

/** What Disruptions shows of the kept routes; a trouble that is a notice too is said once. */
export function checkedOf(routes: RouteNow[], now: Date): Checked {
  const notices = noticesOf(routes);
  return {
    asked: now.getTime(),
    notices,
    trouble: routes.flatMap((r) => {
      const title = troubleOf(r);
      return title && !notices.some((n) => n.title === title) ? [{ route: r.route.name, title }] : [];
    }),
    late: Object.fromEntries(routes.map((r) => [r.route.name, r.journey ? lateBy(r.journey) : 0])),
  };
}
