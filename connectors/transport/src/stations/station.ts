// What leaves a station: its kinds of transport, and each kind's directions. Each side of the street, or each platform,
// is its own stop in the feed (its quay), so departures are grouped by it: that is the direction the Person stands on.

import type { LineColour } from "@roosterhill/connector";
import { minutesBetween } from "../journeys/legs";
import type { Departure } from "../services/transitous";
import { say } from "../words/words";
import { clockAt, shortName } from "../words/written";
import { badge, KINDS, kindOf, lineColour, RAIL } from "./lines";

/** One line's next vehicle, as a row says it. `href` is what it opens. */
type Departing = {
  mark: { label: string; line: LineColour };
  to: string;
  /** Minutes to go (`unit` "min") when live, the clock time from a timetable. */
  when: string;
  unit?: string;
  /** The times after it: "11, 21", or clock times. */
  after?: string;
  late?: string;
  cancelled?: boolean;
  href?: string;
};

/**
 * One way out of a station: "Track" with its number as `mark`, or "Next stop Uilenstede" where there are no platforms;
 * `lead` puts the mark first ("C Next stop A.J. Ernststraat").
 */
type Direction = { title: string; mark?: string; lead?: boolean; departures: Departing[] };

type Station = { icon: string; kinds: { label: string; live: boolean; directions: Direction[] }[] };

/** One line to one place from one platform: its next departure and up to two after it. */
export type Leaving = {
  first: Departure;
  later: Departure[];
  /** The window it opens on the page. */
  href?: string;
};

/** The platform a departure leaves from, among those of its kind. */
export const wayOf = (d: Departure) =>
  `${kindOf(d.mode)}|${(RAIL.test(d.mode) ? d.track : undefined) ?? d.quay ?? d.track ?? ""}`;

/** Each line to each place once per platform, soonest first, with the next two after it. */
export function linesOf(departures: Departure[], now: Date): Leaving[] {
  const lines = new Map<string, Leaving>();
  // Transitous also sends what left in the last minute: gone is gone.
  for (const d of departures.filter((x) => Date.parse(x.time) >= now.getTime() - 30_000)) {
    const key = `${wayOf(d)}|${d.line}|${d.headsign}`;
    const seen = lines.get(key);
    if (!seen) lines.set(key, { first: d, later: [] });
    // One that is cancelled is no time to wait for.
    else if (seen.later.length < 2 && !d.cancelled) seen.later.push(d);
  }
  return [...lines.values()].sort((a, b) => Date.parse(a.first.time) - Date.parse(b.first.time));
}

/** A direction's heading: "Track 1", "C Next stop A.J. Ernststraat", "Platform A", or where its first one goes. */
function heading({ first }: Leaving): Pick<Direction, "title" | "mark" | "lead"> {
  if (RAIL.test(first.mode) && first.track) return { title: say("Track"), mark: first.track };
  const next = first.onward?.[0]?.name;
  if (next)
    return {
      title: say("Next stop {stop}", { stop: shortName(next, first.stop) }),
      ...(first.track ? { mark: first.track, lead: true } : {}),
    };
  if (first.track) return { title: say("Platform"), mark: first.track };
  return { title: first.headsign ? say("To {headsign}", { headsign: first.headsign }) : say("Departures") };
}

/** When a line leaves: minutes to go when the station is live, clock times from a timetable. */
function times({ first, later }: Leaving, live: boolean, now: Date, tz: string | undefined) {
  const soon = (d: Departure) => {
    const m = Math.max(0, minutesBetween(now.toISOString(), d.time) ?? 0);
    return live && m < 60 ? m : undefined;
  };
  const at = (d: Departure) => String(soon(d) ?? clockAt(d.time, tz));
  const m = soon(first);
  return {
    ...(m === 0
      ? { when: say("Now") }
      : m === undefined
        ? { when: at(first) }
        : { when: at(first), unit: "min" }),
    ...(later.length ? { after: later.map(at).join(", ") } : {}),
  };
}

const ICONS: Record<string, string> = { Train: "train", Metro: "metro", Tram: "tram", Ferry: "ship" };

/** A station: its kinds in a set order (trains first), and each kind's directions, `ways` and `perWay` at most. */
export function stationOf(o: {
  name: string;
  tz?: string | undefined;
  lines: Leaving[];
  now: Date;
  perWay: number;
  ways: number;
}): Station {
  const kinds = KINDS.flatMap((label) => {
    const ways = new Map<string, { head: ReturnType<typeof heading>; lines: Leaving[] }>();
    const byQuay = new Map<string, Leaving[]>();
    const own = o.lines.filter((l) => kindOf(l.first.mode) === label);
    // Each kind has its own operators: live trains say nothing of the buses.
    const live = own.some((l) => l.first.live);
    for (const l of own) byQuay.set(wayOf(l.first), [...(byQuay.get(wayOf(l.first)) ?? []), l]);
    for (const [way, lines] of byQuay) {
      const head = heading(lines[0] as Leaving);
      // Two sides of a square with no platforms, both on to the same next stop, are one direction.
      const key = head.mark ? way : head.title;
      const seen = ways.get(key);
      if (seen) seen.lines.push(...lines);
      else ways.set(key, { head, lines: [...lines] });
    }
    if (!ways.size) return [];
    const time = (l: Leaving | undefined) => Date.parse(l?.first.time ?? "");
    let all = [...ways.values()];
    for (const w of all) w.lines = merged(w.lines).sort((a, b) => time(a) - time(b));
    // The ones that leave soonest, then in the order the tracks lie.
    all = all.sort((a, b) => time(a.lines[0]) - time(b.lines[0])).slice(0, o.ways);
    if (all.every((w) => w.head.mark))
      all.sort((a, b) => (a.head.mark ?? "").localeCompare(b.head.mark ?? "", "en", { numeric: true }));
    const directions = all.map(
      ({ head, lines }): Direction => ({
        ...head,
        departures: lines.slice(0, o.perWay).map((l) => {
          const d = l.first;
          return {
            mark: { label: badge(d.line), line: lineColour(d.mode, d.color, d.textColor, d.line) },
            to: d.headsign ? shortName(d.headsign, d.stop ?? o.name) : badge(d.line),
            ...times(l, live, o.now, o.tz),
            ...(d.delayMin && d.delayMin > 0 && !d.cancelled
              ? { late: say("{n} min late", { n: d.delayMin ?? 0 }) }
              : {}),
            ...(d.cancelled ? { cancelled: true } : {}),
            ...(l.href ? { href: l.href } : {}),
          };
        }),
      }),
    );
    return [{ label, live, directions }];
  });
  return { icon: ICONS[kinds[0]?.label ?? ""] ?? "bus", kinds };
}

/** The same line to the same place from two sides joined into one, its times in order. */
function merged(lines: Leaving[]): Leaving[] {
  const out = new Map<string, Leaving>();
  for (const l of lines) {
    const key = `${l.first.line}|${l.first.headsign}`;
    const seen = out.get(key);
    if (!seen) {
      out.set(key, l);
      continue;
    }
    const [early, late] = Date.parse(seen.first.time) <= Date.parse(l.first.time) ? [seen, l] : [l, seen];
    const later = [...early.later, late.first, ...late.later]
      .filter((d) => !d.cancelled)
      .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
      .slice(0, 2);
    out.set(key, { ...early, later });
  }
  return [...out.values()];
}
