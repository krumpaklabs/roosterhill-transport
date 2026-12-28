// What a notification says while a journey is followed (board TransportFollowAlerts), and when to look again. The store
// wakes itself for it (store.ts): the phone can be away, so it goes by the times the vehicles have now and the step, and
// never knows where the Person is.
import type { Notice } from "@roosterhill/connector";
import type { Following } from "../data";
import type { Journey, Leg } from "../journeys/legs";
import { say } from "../words/words";
import { clockAt } from "../words/written";
import { called, endOf, nameOf, platform } from "./follow";
import { laterOnes, type WayOn } from "./next-one";
import { rideStep, rides, rideToBoard, stepNow, stepOff, stepOn } from "./rides";

/** The kinds of notification, the most pressing first. */
export const KINDS = ["cancelled", "off", "track", "late", "change", "soon"] as const;
export type Kind = (typeof KINDS)[number];

/** What was said, by its kind and ride ("late-2"), so nothing is said twice: a delay, a track, a time it leaves. */
export type Told = Record<string, number | string>;

/** One thing to say, and what to remember once it is said. */
export type Due = { kind: Kind; notice: Notice & { tag: string }; told: Told };

const MINUTE = 60_000;
/** How many minutes before a ride leaves the Person can choose to be told, and the one it starts with. */
export const AHEAD = [2, 5, 10, 15, 20, 30, 45, 60] as const;
export const AHEAD_FIRST = 5;
/** What the Person set for their notifications: the kinds they don't want, and how long before a ride leaves (minutes). */
type Wants = { quiet?: readonly Kind[]; ahead?: number };
/** Leaving this much later than said, it is said again. */
const AGAIN_MS = 5 * MINUTE;
/** Before getting off, when the stop before it is long gone. */
const OFF_MS = 4 * MINUTE;
/** Fewer minutes than this between two delays aren't worth a word. */
const LATER = 2;
/** After reaching a station, "leaves in 5 min" within this of it would say the same again. */
const JUST_SAID_MS = 2 * MINUTE;
/** Closer than this to a moment, the times are asked for every few minutes, and the ways on after a ride with them. */
const NEAR_MS = 30 * MINUTE;

type Followed = Pick<Following, "journey" | "ran" | "next" | "step" | "lead" | "told">;

const ms = (iso: string) => Date.parse(iso);
const live = (f: Followed): Journey => f.ran ?? f.journey;

/** When to say to get off: past the stop before, but not long before. */
const offAt = (l: Leg) => Math.max(ms(l.stops.at(-1)?.time ?? l.from.time), ms(l.to.time) - OFF_MS);

/** A ride still to take or on now, with what its notifications need to know. */
type Ride = {
  j: Journey;
  now: Date;
  /** Its place in the journey, itself as planned and as it runs now, and what leaves after it. */
  i: number;
  planned: Leg;
  ride: Leg;
  later: WayOn[];
  told: Told;
  /** How long before it leaves to say so (ms). */
  ahead: number;
};
type Said = { title: string; body: string; value: number | string; also?: Told | undefined };

const clock = (r: Ride, iso: string) => clockAt(iso, r.j.legs[0]?.from.tz);
/** ", then 15:28", with its name when it isn't the same line. */
const then = (r: Ride, first: Leg, second: Leg | undefined) =>
  second
    ? `, ${nameOf(second) === nameOf(first) ? say("then {clock}", { clock: clock(r, second.from.time) }) : say("then {name} at {clock}", { name: nameOf(second), clock: clock(r, second.from.time) })}`
    : "";

function cancelled(r: Ride): Said | undefined {
  if (!r.ride.cancelled || r.planned.cancelled || r.told[`cancelled-${r.i}`]) return;
  const [next] = r.later;
  const instead = next
    ? `. ${say("Next one {clock}, arrive {arrives}", { clock: clock(r, next.ride.from.time), arrives: clock(r, next.arrives) })}`
    : "";
  return {
    title: say("{name} is cancelled", { name: nameOf(r.ride) }),
    body: `${called(r.ride.from.name)}, ${clock(r, r.ride.from.time)}${instead}`,
    value: 1,
  };
}

function off(r: Ride): Said | undefined {
  const { ride, j, i } = r;
  const t = r.now.getTime();
  if (r.told[`off-${i}`] || t < offAt(ride) || t >= ms(ride.to.time)) return;
  const walk = j.legs[i + 1];
  const after = j.legs.slice(i + 1).find((l) => l.mode !== "WALK");
  const to = after ? (platform(after) ?? nameOf(after)) : endOf(j);
  const on =
    walk?.mode === "WALK" ? [say("then walk {n} min to {to}", { n: Math.max(1, walk.minutes), to })] : [];
  return {
    title: say("Get off at the next stop"),
    body: [
      say("{stop} at {clock}", { stop: called(ride.to.name), clock: clock(r, ride.to.time) }),
      ...on,
    ].join(", "),
    value: 1,
  };
}

function track(r: Ride): Said | undefined {
  const { ride } = r;
  const was = r.told[`track-${r.i}`] ?? r.planned.from.track;
  if (ride.cancelled || was === undefined || !ride.from.track || ride.from.track === was) return;
  const before = platform({ ...ride, from: { ...ride.from, track: String(was) } });
  return {
    title: say("{name} now leaves from {platform}", { name: nameOf(ride), platform: platform(ride) ?? "" }),
    body: say("{stop}, {clock}, was {before}", {
      stop: called(ride.from.name),
      clock: clock(r, ride.from.time),
      before: before ?? "",
    }),
    value: ride.from.track,
  };
}

function late(r: Ride): Said | undefined {
  const { ride } = r;
  const delay = ride.delayMin ?? 0;
  const was = Number(r.told[`late-${r.i}`] ?? r.planned.delayMin ?? 0);
  if (ride.cancelled || !ride.live || Math.abs(delay - was) < LATER) return;
  const name = nameOf(ride);
  const title =
    delay >= 1
      ? say("{name} is {n} min late", { name, n: delay })
      : delay <= -1
        ? say("{name} leaves {n} min early", { name, n: -delay })
        : say("{name} is on time again", { name });
  return {
    title,
    body: say("{stop}, now {clock}", { stop: called(ride.from.name), clock: clock(r, ride.from.time) }),
    value: delay,
  };
}

/** Off the ride before: the next two from here, without the one meant when it is cancelled or has left. */
function change(r: Ride): Said | undefined {
  if (r.told[`change-${r.i}`]) return;
  const { ride } = r;
  const leaves = ms(ride.from.time);
  const here = called(ride.from.name);
  const gone = ride.cancelled || leaves < r.now.getTime();
  const [name, at] = [nameOf(ride), clock(r, ride.from.time)];
  const [first, second] = [...(gone ? [] : [ride]), ...r.later.map((w) => w.ride)];
  if (!first)
    return {
      title: ride.cancelled ? say("{name} is cancelled", { name }) : say("{name} has left", { name }),
      body: `${here}, ${at}`,
      value: 1,
    };
  const what =
    gone &&
    (ride.cancelled
      ? say("the {clock} is cancelled", { clock: at })
      : say("the {clock} has left", { clock: at }));
  return {
    title: `${say("{name} at {clock}", { name: nameOf(first), clock: clock(r, first.from.time) })}${then(r, first, second)}`,
    body: [here, platform(first), what].filter(Boolean).join(", "),
    value: 1,
    also: leaves - r.now.getTime() <= r.ahead + JUST_SAID_MS ? { [`soon-${r.i}`]: leaves } : undefined,
  };
}

/** Said again when it leaves so much later that the first time was no use. */
function soon(r: Ride): Said | undefined {
  const { ride } = r;
  const leaves = ms(ride.from.time);
  const left = leaves - r.now.getTime();
  const said = r.told[`soon-${r.i}`];
  if (ride.cancelled || left < 0 || left > r.ahead) return;
  if (said !== undefined && leaves - Number(said) < AGAIN_MS) return;
  const minutes = Math.round(left / MINUTE);
  return {
    title:
      minutes < 1
        ? say("{name} leaves now", { name: nameOf(ride) })
        : say("{name} leaves in {n} min", { name: nameOf(ride), n: minutes }),
    body: `${called(ride.from.name)}, ${clock(r, ride.from.time)}${then(r, ride, r.later[0]?.ride)}`,
    value: leaves,
  };
}

const SAY = { cancelled, off, track, late, change, soon } satisfies Record<
  Kind,
  (r: Ride) => Said | undefined
>;

/** The kinds that fit a ride at a step: one still to come, one to get on now, or the one the Person is on. */
function kindsAt(step: number, k: number, told: Told, i: number, quiet: readonly Kind[]): readonly Kind[] {
  if (step > stepOff(k)) return [];
  if (step === stepOff(k)) return ["off"];
  if (step < stepOn(k)) return ["cancelled", "track", "late"];
  // Reaching the station says it all at once.
  if (k > 0 && !told[`change-${i}`] && !quiet.includes("change"))
    return ["cancelled", "track", "late", "change"];
  return ["cancelled", "track", "late", "soon"];
}

/**
 * Everything there is to say now, the most pressing first, but for the kinds the Person doesn't want to hear of (`quiet`):
 * those are as if they never were, so one turned on again says what is so by then.
 */
export function notices(f: Followed, now: Date, { quiet = [], ahead = AHEAD_FIRST }: Wants = {}): Due[] {
  const j = live(f);
  const step = stepNow(j, rideStep(f), now);
  const told = f.told ?? {};
  const due = rides(j).flatMap((i, k) => {
    const [ride, planned] = [j.legs[i] as Leg, f.journey.legs[i] as Leg];
    const r: Ride = {
      j,
      now,
      i,
      planned,
      ride,
      later: laterOnes(f.next ?? [], i, ride, now),
      told,
      ahead: ahead * MINUTE,
    };
    return kindsAt(step, k, told, i, quiet).flatMap((kind): Due[] => {
      if (quiet.includes(kind)) return [];
      const said = SAY[kind](r);
      if (!said) return [];
      const { title, body, value, also } = said;
      const tag = `${kind}-${i}`;
      return [{ kind, notice: { title, body, url: "/c/transport", tag }, told: { [tag]: value, ...also } }];
    });
  });
  return due.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
}

/** What was said, without the rides said to leave soon that leave later than that by now: `ahead` was made shorter. */
export const untold = (told: Told, ahead: number, now: Date): Told =>
  Object.fromEntries(
    Object.entries(told).filter(
      ([tag, leaves]) => !tag.startsWith("soon-") || Number(leaves) - now.getTime() <= ahead * MINUTE,
    ),
  );

/** Whether to ask what leaves after the next ride to get on: only when it matters soon, as each time is a plan. */
export function wantsNext(f: Followed, now: Date): boolean {
  const j = live(f);
  const ride = j.legs[rideToBoard(j, stepNow(j, rideStep(f), now)) ?? -1];
  return Boolean(ride && (ride.cancelled || ms(ride.from.time) - now.getTime() < NEAR_MS));
}

/**
 * When to look at a followed journey again (ms): at its next moment, after a minute close to one, after five within
 * half an hour of it, and otherwise after a quarter. Null when no moment is left.
 */
export function lookAgain(f: Followed, now: Date, ahead: number = AHEAD_FIRST): number | null {
  const j = live(f);
  const t = now.getTime();
  const step = stepNow(j, rideStep(f), now);
  const moments = rides(j).flatMap((i, k) => {
    const l = j.legs[i] as Leg;
    if (step > stepOff(k)) return [];
    return [ms(l.from.time) - ahead * MINUTE, ms(l.from.time), offAt(l), ms(l.to.time)];
  });
  const next = Math.min(...moments.filter((m) => m > t));
  if (next === Number.POSITIVE_INFINITY) return null;
  const left = next - t;
  // Days ahead nothing is known of it yet.
  if (left > 24 * 60 * MINUTE) return next - 24 * 60 * MINUTE;
  if (left > NEAR_MS) return Math.min(next - NEAR_MS, t + 15 * MINUTE);
  // A moment's own second still counts as before it.
  return Math.min(next + 1000, t + (left < 10 * MINUTE ? 1 : 5) * MINUTE);
}
