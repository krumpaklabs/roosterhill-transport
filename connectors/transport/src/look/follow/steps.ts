// A journey followed, step by step: leaving for the stop, on and off each ride, the walk at the end, and being there. Each
// step says what to do now, and what to do about a ride that is late, moved or gone.
import type { FollowedStep, StepMark } from "@roosterhill/connector/own/transport";
import { called, endOf, platform } from "../../follow/follow";
import { laterOnes, type NextOnes, type WayOn } from "../../follow/next-one";
import { type Journey, type Leg, minutesBetween, spotOf } from "../../journeys/legs";
import { clockAt, shortName } from "../../words";
import { changes, does, HERE, isLate, isWalk, long, markOf, nameOf, ridesOf } from "../bits";

const MINUTE = 60_000;
/** A step is over by the Person's location only this close to its time: a journey can pass its end earlier on. */
const EARLY_MS = 3 * MINUTE;
/** From how long before a ride being at its stop counts as having left for it. */
const THERE_MS = 45 * MINUTE;

export type Following = {
  key: string;
  /** With its times as they are now. */
  journey: Journey;
  /** As it was planned: what a track was. */
  planned: Journey;
  next?: NextOnes[] | undefined;
  lead?: boolean | undefined;
  /** What the Person calls where they start. */
  start?: string | undefined;
};

/** A journey that starts on foot starts with leaving for the stop. */
export const leads = (j: Journey) => isWalk(j.legs[0]) && ridesOf(j).length > 0;
/** How many steps a journey has: `stepsFor` makes exactly these. */
export const stepCount = (j: Journey) =>
  (leads(j) ? 1 : 0) + 2 * ridesOf(j).length + (isWalk(j.legs.at(-1)) ? 1 : 0) + 1;

const ms = (iso: string) => Date.parse(iso);
const back = (iso: string, by: number) => new Date(ms(iso) - by).toISOString();
const walkIn = (l: Leg | undefined) => (l && isWalk(l) ? Math.max(1, l.minutes) : 0);
const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
const onTrack = (l: Leg) => (platform(l) ? `${nameOf(l)}, ${platform(l)}` : nameOf(l));
/** "from track 3, ", for before when it arrives. */
const fromTrack = (l: Leg) => (platform(l) ? ` from ${platform(l)}` : "");

/** "Leave home", "Leave Damrak 1", or only "Leave now". */
const leaving = (start: string | undefined) =>
  !start || start === HERE ? "Leave now" : `Leave ${/^home$/i.test(start) ? "home" : shortName(start)}`;

export function stepsFor(f: Following, now: Date): FollowedStep[] {
  const { journey: j, planned, next = [] } = f;
  const { legs } = j;
  const last = legs.at(-1);
  if (!last) return [];
  const tz = ridesOf(j)[0]?.from.tz ?? legs[0]?.from.tz;
  const clock = (iso: string) => clockAt(iso, tz);
  const end = { mark: "end" as const, text: endOf(j), time: clock(j.end) };
  const rides = legs.flatMap((l, i) => (isWalk(l) ? [] : [{ l, i }]));
  const lastRide = rides.at(-1)?.l;
  const late = (lastRide?.live && minutesBetween(lastRide.to.due, lastRide.to.time)) || 0;
  const arrive = `Arrive ${end.time}${lastRide?.live ? (late > 0 ? `, ${late} min late` : ", on time") : ""}`;

  /** What is still to come after ride `k`: each change, each ride, the walk at the end, and the end. */
  const ahead = (k: number): FollowedStep["ahead"] => [
    ...rides.slice(k + 1).flatMap(({ l, i }, n) => {
      const before = rides[k + n]?.l;
      const change = before && {
        mark: { icon: "arrow-left-right" } as StepMark,
        text: `Change at ${called(before.to.name)}`,
        time: clock(before.to.time),
      };
      const walk = walkIn(legs[i - 1]);
      const by = walk && !n && change ? { ...change, text: `${change.text}, ${walk} min walk` } : change;
      return [...(by ? [by] : []), { mark: markOf(l), text: onTrack(l), time: clock(l.from.time) }];
    }),
    ...(isWalk(last) && rides.length
      ? [{ mark: { icon: "walk" }, text: `Walk ${walkIn(last)} min`, time: clock(last.from.time) }]
      : []),
    end,
  ];

  /** A ride later in the journey that goes wrong, said under the title from step to step. */
  const trouble = (k: number): Pick<FollowedStep, "sub" | "warn"> | undefined => {
    const gone = rides.slice(k).find(({ l }) => l.cancelled)?.l;
    if (gone) return { sub: `${nameOf(gone)} at ${clock(gone.from.time)} is cancelled`, warn: true };
    const missed = rides.slice(k).find(({ l, i }, n) => {
      const before = rides[k + n - 1]?.l;
      return before && ms(before.to.time) + walkIn(legs[i - 1]) * MINUTE > ms(l.from.time);
    })?.l;
    return missed && { sub: `You may miss ${nameOf(missed)} at ${clock(missed.from.time)}`, warn: true };
  };

  const box = (w: WayOn, title: string, note: string) => ({
    mark: markOf(w.ride),
    title,
    note,
    until: w.ride.from.time,
  });

  /** Getting on ride `k`. */
  const on = (k: number): FollowedStep => {
    const { l, i } = rides[k] as { l: Leg; i: number };
    const was = planned.legs[i]?.from.track;
    const [start, stop] = [spotOf(l.from), spotOf(l.to)];
    const way = [start, ...l.stops.map((x) => x.at), stop].filter((x) => x !== undefined);
    const over = start && way.length > 1 ? { over: { at: start, from: back(l.from.time, MINUTE), way } } : {};
    const [one, two] = laterOnes(next, i, l, now);
    const rest = { sub: arrive, ...trouble(k), ahead: ahead(k), until: l.from.time, ...over };
    const arrives = (w: WayOn) => `arrive ${clock(w.arrives)}`;
    const leaves = (w: WayOn) => `${clock(w.ride.from.time)}${fromTrack(w.ride)}, ${arrives(w)}`;
    const nextOne = one ? { next: box(one, "Next one", leaves(one)) } : {};

    if (l.cancelled) {
      if (!one)
        return {
          ...rest,
          mark: { icon: "triangle-alert", tone: "bad" },
          title: `${nameOf(l)} is cancelled`,
          note: "Nothing later was found",
          instead: { label: "Find another way", send: does("follow-again", { key: f.key, leg: String(i) }) },
        };
      const more = minutesBetween(j.end, one.arrives) ?? 0;
      const named =
        nameOf(one.ride) === nameOf(l)
          ? `${nameOf(one.ride)} at ${clock(one.ride.from.time)}`
          : nameOf(one.ride);
      return {
        ...rest,
        sub: `Arrive ${clock(one.arrives)}${more > 0 ? `, ${more} min later` : ""}`,
        warn: false,
        mark: markOf(one.ride),
        title: `Take the ${named}`,
        note: capital([platform(one.ride), `the ${nameOf(l)} is cancelled`].filter(Boolean).join(", ")),
        until: one.ride.from.time,
        ...(two ? { next: box(two, `Or ${nameOf(two.ride)}`, capital(arrives(two))) } : {}),
        ahead: [{ ...end, time: clock(one.arrives) }],
        instead: {
          label: "Take this one",
          send: does("follow-take", {
            key: f.key,
            leg: String(i),
            time: one.ride.from.time,
            line: one.ride.line ?? "",
          }),
        },
      };
    }

    const before = rides[k - 1]?.l;
    const walk = walkIn(legs[i - 1]);
    if (before) {
      const spare = minutesBetween(before.to.time, l.from.time) ?? 0;
      if (walk > spare || spare < 0)
        return {
          ...rest,
          sub: `Arrive ${end.time}, if you make it`,
          warn: false,
          mark: { icon: "triangle-alert", tone: "now" },
          title: `You may miss the ${clock(l.from.time)}`,
          note: `${Math.max(0, spare)} min to change${walk ? `, ${walk} min walk${platform(l) ? ` to ${platform(l)}` : ""}` : ""}`,
          ...nextOne,
        };
    }
    if (l.from.track && was && l.from.track !== was)
      return {
        ...rest,
        mark: { icon: "triangle-alert", tone: "now" },
        title: `Now from ${platform(l)}`,
        note: `Was ${platform({ ...l, from: { ...l.from, track: was } })}`,
        ahead: [{ mark: markOf(l), text: `${nameOf(l)} leaves`, time: clock(l.from.time) }, ...ahead(k)],
        ...nextOne,
      };
    if (before) {
      const to = platform(l);
      return {
        ...rest,
        mark: { icon: "arrow-left-right", tone: "now" },
        title: `Change at ${called(before.to.name)}`,
        note: walk
          ? `Walk${to ? ` to ${to}` : ""}, ${walk} min`
          : to
            ? `Stay for ${to}`
            : `${nameOf(l)} at ${clock(l.from.time)}`,
        ahead: walk
          ? [
              { mark: { icon: "walk" }, text: `Walk${to ? ` to ${to}` : ""}`, time: `${walk} min` },
              ...ahead(k),
            ]
          : ahead(k),
        next: {
          mark: markOf(l),
          title: `${nameOf(l)} ${clock(l.from.time)}${to ? `, ${to}` : ""}`,
          ...(one
            ? {
                note: `Then ${clock(one.ride.from.time)}${platform(one.ride) ? `, ${platform(one.ride)}` : ""}`,
              }
            : {}),
        },
      };
    }
    if (isLate(l)) {
      // One that is there sooner than this one is by now.
      const quicker = (next.find((n) => n.leg === i)?.found ?? []).find(
        (w) =>
          w.ride.tripId !== l.tripId && ms(w.ride.from.time) >= now.getTime() && ms(w.arrives) < ms(j.end),
      );
      return {
        ...rest,
        mark: markOf(l),
        title: `${nameOf(l)} leaves ${clock(l.from.time)}`,
        note: [platform(l) && capital(platform(l) as string), `${l.delayMin} min late`]
          .filter(Boolean)
          .join(", "),
        ...(quicker ? { next: box(quicker, `Quicker: ${nameOf(quicker.ride)}`, leaves(quicker)) } : nextOne),
      };
    }
    return {
      ...rest,
      mark: markOf(l),
      title: `${nameOf(l)} leaves`,
      note: platform(l) ? capital(platform(l) as string) : `${called(l.from.name)}, ${clock(l.from.time)}`,
      ...nextOne,
    };
  };

  /** Getting off ride `k`. */
  const off = (k: number): FollowedStep => {
    const { l, i } = rides[k] as { l: Leg; i: number };
    const at = spotOf(l.to);
    const track = l.to.track && platform({ ...l, from: { ...l.from, track: l.to.track } });
    // Walking there is said by the step after it.
    const more = rides[k + 1] || isWalk(legs[i + 1]);
    return {
      sub: arrive,
      ...trouble(k + 1),
      mark: markOf(l),
      title: `Get off at ${called(l.to.name)}`,
      note: track || clock(l.to.time),
      until: l.to.time,
      calls: [...l.stops.map((x) => x.arrives ?? x.time), l.to.time],
      ahead: more ? ahead(k) : [end],
      ...(at ? { over: { at, from: back(l.to.time, EARLY_MS) } } : {}),
    };
  };

  const first = rides[0]?.l;
  const steps: FollowedStep[] = rides.flatMap((_, k) => [on(k), off(k)]);
  // One followed from the older page has no such step.
  if (first && f.lead) {
    const at = spotOf(first.from);
    steps.unshift({
      sub: arrive,
      ...trouble(0),
      mark: markOf(first),
      title: leaving(f.start),
      note: `At ${clock(j.start)}, walk ${walkIn(legs[0])} min to ${called(first.from.name)}`,
      until: j.start,
      ahead: [{ mark: markOf(first), text: onTrack(first), time: clock(first.from.time) }, ...ahead(0)],
      ...(at ? { over: { at, from: back(first.from.time, THERE_MS) } } : {}),
    });
  }
  if (isWalk(last)) {
    const at = spotOf(last.to);
    steps.push({
      sub: arrive,
      mark: { icon: "walk", tone: "now" },
      title: `Walk to ${endOf(j)}`,
      note: `${walkIn(last)} min, there at ${end.time}`,
      until: last.to.time,
      ahead: [],
      ...(at ? { over: { at, from: last.from.time } } : {}),
    });
  }
  steps.push({
    head: "You are there",
    sub: `${end.time}${lastRide?.live ? (late > 0 ? `, ${late} min late` : ", on time") : ""}`,
    mark: { icon: "check", tone: "good" },
    title: endOf(j),
    note: `${long(j.minutes)}, ${j.transfers ? changes(j) : "no changes"}`,
    ahead: [],
    instead: { label: "The way back", send: does("way-back", { key: f.key }) },
  });
  return steps;
}
