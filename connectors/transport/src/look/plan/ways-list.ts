// Ways to get there, as rows: times, what one rides, and how long it takes. On the page and in the chat.
import type { WayRow } from "@roosterhill/connector/own/transport";
import type { Journey } from "../../journeys/legs";
import { say } from "../../words/words";
import { big, changes, clockOf, isLate, markOf, ridesOf, trackOf } from "../bits";

export function wayRow(j: Journey, to: { href?: string; ask?: string; fastest?: boolean } = {}): WayRow {
  const clock = clockOf(j);
  const rides = ridesOf(j);
  const [first] = rides;
  const track = first && trackOf(first.mode, first.from.track);
  const late = first && isLate(first) ? say("{n} min late", { n: first.delayMin ?? 0 }) : undefined;
  return {
    from: clock(j.start),
    to: clock(j.end),
    ...(to.fastest ? { fastest: true } : {}),
    marks: rides.map(markOf),
    // With a change, the track of the first ride alone says little.
    ...(track && rides.length === 1 ? { track } : {}),
    note: rides.length ? changes(j) : say("On foot"),
    ...(late ? { late } : {}),
    ...big(j.minutes),
    ...(j.legs.some((l) => l.cancelled) ? { cancelled: true } : {}),
    ...(to.href ? { href: to.href } : {}),
    ...(to.ask ? { ask: to.ask } : {}),
  };
}

/** The one that takes the least time, of several; the first of two that take as long. */
export function fastestOf(journeys: Journey[]): number {
  const goes = journeys.filter((j) => !j.legs.some((l) => l.cancelled));
  if (goes.length < 2) return -1;
  const least = Math.min(...goes.map((j) => j.minutes));
  return journeys.findIndex((j) => j.minutes === least && goes.includes(j));
}
