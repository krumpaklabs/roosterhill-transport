// A stop as its sign and a column per direction (kit/station): on the Transport page under Your stops, and in the
// chat card for a stop's departures. Each side of the street, or each platform, is its own stop in the feed (its
// quay), so departures are grouped by it: that is the direction the Person stands on.

import type { LineMark, Part, StopDirection } from "@roosterhill/connector";
import { badge, lineColour, RAIL } from "./lines";
import { clockAt, shortName } from "./page";
import { type Departure, type Journey, minutesBetween } from "./transitous";

/** One departure to show, with the stop its vehicle calls at next (from its run) and the window it opens. */
export type Waiting = { dep: Departure; next?: string | undefined; href?: string };

/** The icon of a stop's sign: its most frequent mode. */
function iconOf(deps: Departure[]) {
  const count = new Map<string, number>();
  for (const d of deps) {
    const icon = RAIL.test(d.mode)
      ? "train"
      : d.mode === "TRAM"
        ? "tram"
        : d.mode === "SUBWAY" || d.mode === "METRO"
          ? "metro"
          : d.mode === "FERRY"
            ? "ship"
            : "bus";
    count.set(icon, (count.get(icon) ?? 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "bus";
}

/** "1 h 38 min" or "38 min". */
const span = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);

/** The stop after `stop` on a vehicle's run, by name; none when the run doesn't pass it or ends there. */
export function nextStop(trip: Journey | undefined, stop: string): string | undefined {
  const leg = trip?.legs.find((l) => l.mode !== "WALK");
  if (!leg) return undefined;
  const all = [leg.from, ...leg.stops, leg.to];
  const mine = all.findIndex(
    (p) => p.name === stop || p.name.endsWith(`, ${stop}`) || stop.endsWith(`, ${p.name}`),
  );
  const after = mine === -1 ? undefined : all[mine + 1];
  return after ? shortName(after.name, stop) : undefined;
}

/**
 * A stop's sign and its directions: departures grouped by platform, soonest platform first, at most `perWay` each
 * and `ways` platforms. Live times show minutes to go over the clock; a timetable shows the clock over "about".
 */
export function stationPart(o: {
  name: string;
  tz?: string | undefined;
  waiting: Waiting[];
  now: Date;
  perWay: number;
  ways: number;
  empty?: string;
}): Extract<Part, { kind: "station" }> {
  const now = o.now.getTime();
  const shown = o.waiting.filter((w) => Date.parse(w.dep.time) >= now - 30_000);
  const groups = new Map<string, Waiting[]>();
  for (const w of shown) {
    const key = w.dep.quay ?? w.dep.track ?? "";
    groups.set(key, [...(groups.get(key) ?? []), w]);
  }
  const live = shown.some((w) => w.dep.live);
  const directions: StopDirection[] = [...groups.values()]
    .map((g) => g.sort((a, b) => Date.parse(a.dep.time) - Date.parse(b.dep.time)))
    .sort((a, b) => Date.parse((a[0] as Waiting).dep.time) - Date.parse((b[0] as Waiting).dep.time))
    .slice(0, o.ways)
    .map((g, i): StopDirection => {
      const first = g[0] as Waiting;
      const rail = RAIL.test(first.dep.mode);
      const detail = first.dep.track
        ? `${rail ? "Track" : "Platform"} ${first.dep.track}`
        : first.next
          ? `Next stop ${first.next}`
          : undefined;
      return {
        title: first.dep.headsign ? `Towards ${first.dep.headsign}` : "Departures",
        ...(detail ? { detail } : {}),
        ...(i % 2 === 1 ? { back: true } : {}),
        departures: g.slice(0, o.perWay).map(({ dep, href }) => {
          const m = Math.max(0, minutesBetween(o.now.toISOString(), dep.time) ?? 0);
          const clock = clockAt(dep.time, o.tz);
          const when = live
            ? m === 0
              ? { when: "Now", note: clock }
              : m < 60
                ? { when: String(m), unit: "min", note: clock }
                : { when: clock, note: `in ${span(m)}` }
            : { when: clock, note: m === 0 ? "now" : `about ${span(m)}` };
          return {
            mark: { label: badge(dep.line), line: lineColour(dep.mode, dep.color, dep.textColor, dep.line) },
            to: dep.headsign || badge(dep.line),
            ...when,
            ...(dep.delayMin && dep.delayMin > 0 && !dep.cancelled ? { late: `+${dep.delayMin}` } : {}),
            ...(dep.cancelled ? { cancelled: true } : {}),
            ...(href ? { href } : {}),
          };
        }),
      };
    });
  const lines = new Map<string, LineMark>();
  for (const w of o.waiting) {
    const label = badge(w.dep.line);
    if (!lines.has(label))
      lines.set(label, { label, line: lineColour(w.dep.mode, w.dep.color, w.dep.textColor, w.dep.line) });
  }
  return {
    kind: "station",
    name: o.name,
    icon: iconOf(o.waiting.map((w) => w.dep)),
    lines: [...lines.values()]
      .sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }))
      .slice(0, 12),
    live,
    directions,
    ...(o.empty ? { empty: o.empty } : {}),
  };
}
