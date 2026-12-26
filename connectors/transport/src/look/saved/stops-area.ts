// Your stops: what leaves from each kept one, as its sign with a tab per kind of transport.
import type { Piece } from "@roosterhill/connector";
import type { DepartureRow, TransportOwn } from "@roosterhill/connector/own/transport";
import type { Journey } from "../../journeys/legs";
import type { Departure } from "../../services/transitous";
import { kindOf, kindSaid } from "../../stations/lines";
import { type Leaving, stationOf } from "../../stations/station";
import type { Shown } from "../../store";
import { say } from "../../words/words";
import { clockAt, shortName } from "../../words/written";
import { area, big, does, goes, line, markOf, own, trackOf, until } from "../bits";
import type { Kept } from "../read";

type Kinds = TransportOwn["station"]["kinds"];

/** Rows of a kind on the page: the rest is under All departures. */
export const ROWS = 4;

/** What the Person wants to see of a stop (What to show). */
export function wanted(lines: Leaving[], show: Shown | undefined, kindOf: (d: Departure) => string) {
  if (!show) return lines;
  return lines.filter(
    ({ first: d }) => !show.off?.includes(kindOf(d)) && (!show.to?.length || show.to.includes(d.headsign)),
  );
}

/** A line with the run of its first vehicle, when that was looked up. */
type Line = Leaving & { trip?: Journey | undefined };

/** What a tap asks for: the vehicle's run, and its window with it. */
const looksUp = (d: Departure, stop: string) =>
  d.tripId
    ? {
        send: does("run", {
          trip: d.tripId,
          stop,
          name: d.stop ?? "",
          time: d.time,
          line: d.line,
          headsign: d.headsign,
        }),
      }
    : {};

/** The ones after it: with one in minutes, no clock time of a later one beside it. */
const soonOnes = (after: string) => {
  const each = after.split(", ");
  return each.filter((a, i) => i === 0 || !a.includes(":")).join(", ");
};

/** The kinds in the Person's order: the one they put first, then as they are. */
const inOrder = <T extends { label: string }>(kinds: T[], first: string | undefined) =>
  first ? [...kinds.filter((k) => k.label === first), ...kinds.filter((k) => k.label !== first)] : kinds;

/** A station's kinds with their rows: trains by their track, the rest by the stop they go to next. */
export function kindsOf(
  stop: { id: string; name: string; tz?: string | undefined; show?: Shown | undefined },
  lines: Line[],
  now: Date,
): { kinds: Kinds; live: boolean; icon: string } {
  // Each line is found again by its place here, soonest first, also where it opens no window.
  /** One whose run is known opens at once; another is looked up first. */
  const opens = (n: number) => {
    const l = lines[n];
    if (!l?.href) return {};
    return l.trip || !l.first.tripId ? { href: l.href } : looksUp(l.first, stop.id);
  };
  const numbered = lines.map((l, i) => ({ ...l, href: String(i) }));
  const part = stationOf({ ...stop, lines: numbered, now, perWay: ROWS, ways: ROWS });
  const kinds = inOrder(part.kinds, stop.show?.first).map((k) => {
    const rail = k.label === "Train";
    const each = Math.max(1, Math.floor(ROWS / k.directions.length));
    const rows = k.directions.map((w) => ({
      title: w.mark && !w.lead ? undefined : [w.lead ? w.mark : undefined, w.title].filter(Boolean).join(" "),
      rows: (rail ? w.departures : w.departures.slice(0, each)).map((d): DepartureRow & { n: number } => ({
        n: Number(d.href),
        mark: d.mark,
        to: d.to,
        when: d.when,
        ...(w.mark && !w.lead ? { track: `${w.title} ${w.mark}` } : {}),
        ...(d.unit ? { unit: d.unit } : {}),
        ...(d.after ? { after: say("then {times}", { times: soonOnes(d.after) }) } : {}),
        ...(d.late ? { late: d.late } : {}),
        ...(d.cancelled ? { cancelled: true } : {}),
        ...(k.live ? {} : { note: say("Timetable") }),
        ...opens(Number(d.href)),
      })),
    }));
    // Trains by when they leave, whatever their track; the rest by where it goes next.
    const inTurn = (all: (DepartureRow & { n: number })[]) =>
      all.sort((a, b) => a.n - b.n).map(({ n: _, ...row }): DepartureRow => row);
    const ways = rail
      ? [{ rows: inTurn(rows.flatMap((w) => w.rows)).slice(0, ROWS) }]
      : rows.map(({ title, rows }) => ({ ...(title ? { title } : {}), rows: inTurn(rows) }));
    return { label: kindSaid(k.label), rail, live: k.live, ways };
  });
  return {
    kinds: kinds.map(({ label, ways }) => ({ label, ways })),
    live: kinds.some((k) => k.live),
    icon: part.icon,
  };
}

export type StopNow = {
  id: string;
  name: string;
  tz?: string | undefined;
  show?: Shown | undefined;
  lines: Line[];
  /** When nothing leaves in the next hour: the first that does. */
  next?: Departure | undefined;
  /** Its times couldn't be asked. */
  lost?: boolean | undefined;
};

/** The first vehicle of the morning, where nothing goes now. */
function quiet(s: StopNow, now: Date): Piece {
  const d = s.next;
  if (s.lost) return { part: "note", children: say("No times right now.") };
  if (!d) return { part: "note", children: say("Nothing leaves here soon.") };
  const track = trackOf(d.mode, d.track);
  const [kind, clock] = [kindSaid(kindOf(d.mode)).toLowerCase(), clockAt(d.time, s.tz)];
  const title =
    until(d.time, now) > 18 * 60
      ? say("The next {kind} is at {clock} tomorrow", { kind, clock })
      : say("The next {kind} is at {clock}", { kind, clock });
  const goesTo = d.headsign
    ? say("{name} to {headsign}", { name: d.line, headsign: shortName(d.headsign) })
    : d.line;
  return line(title, {
    icon: "moon",
    note: `${goesTo}${track ? `, ${track.toLowerCase()}` : ""}`,
  });
}

function stopParts(s: StopNow, i: number, now: Date): Piece[] {
  const { kinds, live, icon } = kindsOf(s, s.lines, now);
  const sign = own("station", { id: s.id, name: shortName(s.name), icon, live, more: `#stop-${i}`, kinds });
  return kinds.length ? [sign] : [sign, quiet(s, now)];
}

/** `boards`: how many of the stops have a window with all that leaves. */
export function stopsArea(
  k: Kept,
  stops: StopNow[],
  boards: number,
  { now, down }: { now: Date; down: boolean },
): Piece {
  if (!k.stops.length)
    return area(say("Your stops"), {
      part: "blank",
      icon: "bus",
      title: say("No stops yet"),
      note: say("Add the ones you use most."),
      children: goes(say("Add a stop"), "#add-stop", { kind: "main" }),
    });
  const all = boards === 1 ? "#all-0" : "#leaves";
  return {
    part: "area",
    title: say("Your stops"),
    aside: goes(say("Add"), "#add-stop", { icon: "plus" }),
    children: down
      ? {
          part: "blank",
          icon: "wifi-off",
          title: say("The journey planner doesn't answer"),
          note: say("Your stops and destinations are safe."),
          children: goes(say("Try again"), "/c/transport", { icon: "refresh-cw" }),
        }
      : [
          ...stops.flatMap((s, i) => stopParts(s, i, now)),
          ...(boards ? [goes(say("All departures"), all, { wide: true })] : []),
        ],
  };
}

/** One of many in a list: a vehicle by itself, which opens its own window. */
export function departureRow(
  d: Departure,
  stop: { id: string; tz?: string | undefined },
  now: Date,
): DepartureRow {
  const minutes = until(d.time, now);
  const { value, unit } = big(minutes);
  const clock = clockAt(d.time, stop.tz);
  return {
    mark: markOf(d),
    to: d.headsign ? shortName(d.headsign, d.stop) : d.line,
    ...(d.track ? { track: trackOf(d.mode, d.track) as string } : {}),
    ...(d.delayMin && d.delayMin > 0 && !d.cancelled
      ? { late: say("{n} min late", { n: d.delayMin ?? 0 }) }
      : {}),
    ...(d.cancelled ? { cancelled: true } : {}),
    // Later on, the clock says more than how many minutes that is.
    ...(minutes < 1
      ? { when: say("Now") }
      : minutes < 60
        ? { when: value, unit: unit ?? "", after: clock }
        : { when: clock }),
    ...looksUp(d, stop.id),
  };
}
