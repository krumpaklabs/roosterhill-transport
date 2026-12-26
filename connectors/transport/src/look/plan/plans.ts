// Planning from the pages: From, To and when are kept as they are chosen, and a plan is made of them.
import { ArgError } from "@roosterhill/connector/args";
import type { Draft, End, LastPlan } from "../../data";
import type { Journey } from "../../journeys/legs";
import type { NsPrices } from "../../services/ns";
import type { Transitous } from "../../services/transitous";
import { say } from "../../words/words";
import { clockAt } from "../../words/written";
import { dayIn, isHere, isSpot, spotIn, zone } from "../bits";
import { whenFrom } from "../fields";
import { type Kept, readKept, type Store } from "../read";

export type Tools = { store: Store; planner: Transitous; now: Date; prices?: NsPrices | undefined };

const USED = 4;
/** The first ways of a day are looked for from here on. */
const MORNING = "04:00";

export const keepDraft = (store: Store, country: string | null, draft: Draft) =>
  store.setMemo("draft", JSON.stringify({ ...draft, ...(country ? { country } : {}) }));

/** Remembers a place that was planned from or to, but never where the Person was. */
async function remember(store: Store, k: Kept, ends: End[]) {
  const fresh = ends.filter((e) => !isHere(e.name));
  const used = [...fresh, ...k.used.filter((u) => !fresh.some((e) => e.place === u.place))].slice(0, USED);
  await store.setMemo("used", JSON.stringify(used));
}

/** An address has no name of its own in the planner's answer: it gets the one the Person chose it by. */
export function named(journeys: Journey[], from: End, to: End): Journey[] {
  return journeys.map((j) => ({
    ...j,
    legs: j.legs.map((l, i) => ({
      ...l,
      from: i === 0 && isSpot(from.place) ? { ...l.from, name: from.name } : l.from,
      to: i === j.legs.length - 1 && isSpot(to.place) ? { ...l.to, name: to.name } : l.to,
    })),
  }));
}

/** The day after the one of `at`, on that clock. */
const nextDay = (at: Date, tz: string | undefined) => dayIn(new Date(at.getTime() + 86_400_000), tz);

type Moment = { at: Date; now: Date; start: Date | undefined; journeys: Journey[]; tz: string | undefined };

/** When as it was planned: a day that is gone became the next one, and a journey some time from now isn't "Now". */
function saysWhen(asked: Draft, { at, now, start, journeys: [first], tz }: Moment): Draft {
  if (asked.when !== "0") return asked.day ? { ...asked, day: dayIn(at, tz) } : asked;
  if (!start || !first || start.getTime() - now.getTime() < 3_600_000) return asked;
  const there = zone(first);
  return { ...asked, when: "leave", time: clockAt(start.toISOString(), there), day: dayIn(start, there) };
}

/** Plans From to To, keeps what was found, and what was asked for as the page's own. */
export async function makePlan(
  { store, planner, now, prices }: Tools,
  asked: Draft,
  { page, start }: { page?: string; start?: Date | undefined } = {},
) {
  const k = await readKept(store, now);
  const { from, to } = asked;
  if (!from) throw new ArgError(say("Choose where to start."));
  if (!to) throw new ArgError(say("Choose where to go."));
  if (from.place === to.place) throw new ArgError(say("From and To are the same place."));
  const travel = k.travels ? k.travel : undefined;
  const when = await whenFrom(planner, asked, now, { from: from.place, to: to.place });
  const { arriveBy } = when;
  // A minute early, so the one that leaves then is among them.
  const at = start ? new Date(start.getTime() - 60_000) : when.at;
  const found = await planner.ways(from.place, to.place, { at, arriveBy, travel, page });
  // Paging past the last one shows what was there.
  if (page && !found.journeys.length) throw new ArgError(say("There are no more ways that day."));
  const journeys = named(found.journeys, from, to);
  if (prices) await prices.price(journeys).catch(() => undefined);
  let first: string | undefined;
  if (!journeys.length) {
    const tz = await planner.timeZone(from.place).catch(() => undefined);
    const morning = { when: "leave", time: MORNING, day: nextDay(at, tz) };
    first = await whenFrom(planner, morning, now, { from: from.place, to: to.place })
      .then((m) => planner.plan(from.place, to.place, { at: m.at, travel }))
      .then((later) => later[0]?.start)
      .catch(() => undefined);
  }
  const draft = saysWhen(asked, { at: start ?? when.at, now, start, journeys, tz: when.tz });
  const plan: LastPlan = {
    from: from.name,
    to: to.name,
    fromPlace: from.place,
    toPlace: to.place,
    ...(k.country ? { country: k.country } : {}),
    ...(isSpot(from.place) ? {} : { fromId: from.place }),
    ...(isSpot(to.place) ? {} : { toId: to.place }),
    when: draft.when,
    ...(draft.time ? { time: draft.time } : {}),
    ...(draft.day ? { day: draft.day } : {}),
    earlier: found.earlier,
    later: found.later,
    first,
    journeys,
  };
  await Promise.all([
    store.setMemo("plan", JSON.stringify(plan)),
    keepDraft(store, k.country, draft),
    remember(store, k, [from, to]),
  ]);
  return plan;
}

/** A kept route as From and To; where its ends are comes with the plan. */
export const draftOf = (route: {
  from: { name: string; place: string };
  to: { name: string; place: string };
}): Draft => ({
  from: { ...route.from, at: spotIn(route.from.place) },
  to: { ...route.to, at: spotIn(route.to.place) },
  when: "0",
});

/** The way to take now among them: the first that hasn't left and goes. */
export const bestOf = (journeys: Journey[], now: Date) => {
  const left = (j: Journey) => Date.parse(j.start) < now.getTime() - 60_000;
  const i = journeys.findIndex((j) => !left(j) && !j.legs.some((l) => l.cancelled));
  return i === -1 ? 0 : i;
};
