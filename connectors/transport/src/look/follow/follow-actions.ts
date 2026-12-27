// Following a journey, taking another way when a ride doesn't go, and the way back.
import { ArgError } from "@roosterhill/connector/args";
import { readPushSubscription } from "@roosterhill/connector/push";
import type { Following } from "../../data";
import { over } from "../../follow/follow";
import { stepOn } from "../../follow/rides";
import { type Journey, journeyKey, type Leg, minutesBetween, spotOf } from "../../journeys/legs";
import { say } from "../../words/words";
import { here, isSpot, isWalk, PAGE, ridesOf, WAYS } from "../bits";
import type { Doing } from "../doing";
import { onEarth, setOut } from "../plan/plan-actions";
import { bestOf, makePlan, named, type Tools } from "../plan/plans";
import { readKept } from "../read";
import { leads, stepCount } from "./steps";

async function start(
  { store, now }: Tools,
  journey: Journey,
  key: string,
  name: string | undefined,
  country: string | null,
) {
  const following: Following = {
    key,
    journey,
    ...(country ? { country } : {}),
    ...(leads(journey) ? { lead: true } : {}),
    ...(name ? { start: name } : {}),
    step: 0,
    last: stepCount(journey) - 1,
    at: now.getTime(),
  };
  await store.follow(following);
  return { redirect: PAGE };
}

/** The journey followed, and the ride of it a button is about. */
async function followedRide(tools: Tools, fields: { key?: string; leg?: string }) {
  const { follow } = await readKept(tools.store, tools.now);
  const i = Number(fields.leg);
  const journey = follow?.ran ?? follow?.journey;
  const leg = journey?.legs[i];
  if (!follow || !journey || follow.key !== fields.key || !leg)
    throw new ArgError(say("Plan the journey again."));
  return { follow, journey, leg, i };
}

const placeOf = (p: Leg["from"] | Leg["to"] | undefined) => {
  const at = spotOf(p);
  return at ? `${at.lat},${at.lon}` : (p?.id ?? "");
};

export const followActions: Record<string, Doing> = {
  "follow-step": async ({ store, now }, fields) => {
    const at = Math.min(Number(fields.at) || now.getTime(), now.getTime());
    await store.followStep(fields.key ?? "", Number(fields.step), at);
    return { redirect: PAGE };
  },

  "follow-stop": async ({ store }, { key = "" }) => {
    await store.stopFollowing(key);
    return { redirect: PAGE };
  },

  /** Notifications off, on the phone it was pressed on. The subscription itself turns them on. */
  "follow-notify": async ({ store }, { endpoint }) => {
    await store.stopNotifying(endpoint);
    return { redirect: PAGE };
  },

  /** Only a browser's own push service: the store calls this address while a journey is followed. */
  "push-subscribe": async ({ store }, fields) => {
    const sub = readPushSubscription(fields);
    if (!sub) throw new ArgError(say("This browser can't get notifications."));
    await store.addPushSubscription(sub);
    return { redirect: PAGE };
  },

  "follow-way": async (tools, { way }) => {
    const { plan, draft, country } = await readKept(tools.store, tools.now);
    const journey = plan?.journeys.find((j, i) => journeyKey(j, i) === way);
    if (!plan || !journey || over({ journey }, tools.now)) throw new ArgError(say("Plan the journey again."));
    const name = draft.from?.place === plan.fromPlace ? draft.from?.name : plan.from;
    return start(tools, journey, way ?? "", name, plan.country ?? country);
  },

  /** A destination at a tap: planned from where the Person is, and the way to take followed. */
  "destination-follow": async (tools, fields) => {
    const out = await setOut(tools, fields);
    if ("redirect" in out) return out;
    const { journeys, country } = await makePlan(tools, out.draft);
    const i = bestOf(journeys, tools.now);
    const journey = journeys[i];
    if (!journey) return { redirect: WAYS };
    return start(tools, journey, journeyKey(journey, i), out.draft.from?.name, country ?? null);
  },

  /**
   * From another Connector's page (Travel, for a plan of today): the way there that was picked, by its lines, followed at once.
   * Without a name for where it starts, the Person is there.
   */
  "follow-to": async (tools, { from = "", start: named, place = "", name, lines }) => {
    const [a, b] = [onEarth(from), onEarth(place)];
    if (!a || !b || !name) throw new ArgError(say("Fill in where to go and when."));
    const { journeys, country } = await makePlan(tools, {
      from: named
        ? { name: named.slice(0, 80), place: from, at: a }
        : { name: here(), place: from, at: a, here: true },
      to: { name: name.slice(0, 80), place, at: b },
      when: "0",
    });
    const same = journeys.findIndex(
      (j) =>
        ridesOf(j)
          .map((l) => l.line ?? "")
          .join(",") === lines && !over({ journey: j }, tools.now),
    );
    const i = same < 0 ? bestOf(journeys, tools.now) : same;
    const journey = journeys[i];
    if (!journey) return { redirect: WAYS };
    return start(tools, journey, journeyKey(journey, i), named?.slice(0, 80), country ?? null);
  },

  /** In the place of a ride that doesn't go: the way on that leaves at `time`, after the rides that are over. */
  "follow-take": async (tools, fields) => {
    const { follow, journey, leg, i } = await followedRide(tools, fields);
    const at = Date.parse(fields.time ?? "");
    if (Number.isNaN(at)) throw new ArgError(say("Plan the journey again."));
    const end = journey.legs.at(-1);
    const [from, to] = [leg.from.id ?? placeOf(leg.from), end?.to.id ?? placeOf(end?.to)];
    const { travel, travels } = await readKept(tools.store, tools.now);
    const ways = await tools.planner.plan(from, to, {
      at: new Date(at - 60_000),
      travel: travels ? travel : undefined,
    });
    const found = named(ways, { name: leg.from.name, place: from }, { name: end?.to.name ?? "", place: to });
    const other = found.find((j) => {
      const [first] = ridesOf(j);
      return first && Date.parse(first.from.time) === at && (first.line ?? "") === fields.line;
    });
    if (!other) throw new ArgError(say("That one is gone. Look again in a moment."));
    // Its last walk is still theirs when the new one ends at the same stop.
    const legs = [
      ...journey.legs.slice(0, i),
      ...(isWalk(journey.legs[i - 1]) ? other.legs.slice(isWalk(other.legs[0]) ? 1 : 0) : other.legs),
    ];
    const mine: Journey = {
      start: journey.start,
      end: other.end,
      minutes: minutesBetween(journey.start, other.end) ?? other.minutes,
      transfers: Math.max(0, legs.filter((l) => !isWalk(l)).length - 1),
      legs,
    };
    const lead = Boolean(follow.lead && leads(mine));
    const k = ridesOf({ ...journey, legs: journey.legs.slice(0, i) }).length;
    // What was said of the rides that changed says nothing of the new ones.
    const told = Object.fromEntries(
      Object.entries(follow.told ?? {}).filter(([tag]) => Number(tag.split("-")[1]) < i),
    );
    await tools.store.follow({
      ...follow,
      journey: mine,
      ran: undefined,
      next: undefined,
      told,
      lead,
      step: Math.min(follow.step, stepOn(k) + (lead ? 1 : 0)),
      last: stepCount(mine) - 1,
      at: tools.now.getTime(),
    });
    return { redirect: PAGE };
  },

  /** All ways on from the stop of a ride that doesn't go. */
  "follow-again": async (tools, fields) => {
    const { journey, leg } = await followedRide(tools, fields);
    const end = journey.legs.at(-1)?.to;
    await makePlan(tools, {
      from: { name: leg.from.name, place: leg.from.id ?? placeOf(leg.from), at: spotOf(leg.from) },
      to: { name: end?.name ?? "", place: end?.id ?? placeOf(end), at: spotOf(end) },
      when: "0",
    });
    return { redirect: WAYS };
  },

  /** From the end back to the start, once there. */
  "way-back": async (tools, { key }) => {
    const { follow, draft } = await readKept(tools.store, tools.now);
    if (!follow || follow.key !== key) throw new ArgError(say("Plan the journey again."));
    const { legs } = follow.journey;
    const [first, last] = [legs[0]?.from, legs.at(-1)?.to];
    const end = (p: Leg["from"] | Leg["to"] | undefined, name = p?.name ?? "") => ({
      name,
      place: p?.id && !isSpot(p.id) ? p.id : placeOf(p),
      at: spotOf(p),
    });
    const named =
      draft.to && spotOf(draft.to.at) && placeOf(last) === draft.to.place ? draft.to.name : undefined;
    await makePlan(tools, { from: end(last, named), to: end(first, follow.start), when: "0" });
    await tools.store.stopFollowing(follow.key);
    return { redirect: WAYS };
  },
};
