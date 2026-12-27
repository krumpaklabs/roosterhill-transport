// Planning: From, To, when and how as they are picked, and the ways that come of them.
import { ArgError, isDate } from "@roosterhill/connector/args";
import type { Draft, End, LastPlan, Travel, TravelKind } from "../../data";
import { elsewhere } from "../../load";
import { say } from "../../words/words";
import { endAt } from "../../words/written";
import { here, isSpot, PAGE, spotIn, WAYS } from "../bits";
import { type Doing, type Fields, stopIn } from "../doing";
import { field } from "../fields";
import { freshOf, type Kept, readKept } from "../read";
import { rideFrom } from "../saved/departure-window";
import { keepDraft, makePlan, type Tools } from "./plans";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const KINDS: TravelKind[] = ["train", "metro", "bus", "ferry"];

/** A place given as "latitude,longitude", when it is one on earth. */
export const onEarth = (place: string) => {
  const at = spotIn(place);
  return at && Math.abs(at.lat) <= 90 && Math.abs(at.lon) <= 180 ? at : undefined;
};
const kept = ({ store, now }: Tools) => readKept(store, now);

/** Where a journey begins: the From picked, else where the browser says the Person is now (`here`, "lat,lon"), by its name when that is a destination. */
export function startOf(k: Kept, { here: at = "" }: Fields): End | undefined {
  if (k.open.from) return k.open.from;
  const spot = onEarth(at);
  if (!spot) return undefined;
  const [home] = k.destinations.filter((d) => !elsewhere([d], spot).length);
  return { ...(home ? endAt(home) : { name: here(), place: at, at: spot }), here: true };
}

/**
 * What to plan at a tap: to a destination, or to where To says, from where the Person is unless they picked another From.
 * Without an answer from the browser To stays, and the window of From opens.
 */
export async function setOut(tools: Tools, fields: Fields): Promise<{ draft: Draft } | { redirect: string }> {
  const k = await kept(tools);
  const { from: _, to: open, when, time, ...rest } = k.open;
  const goal = k.destinations.find((d) => d.name === fields.destination);
  if (fields.destination && !goal) throw new ArgError(say("That destination is gone."));
  const to = goal ? endAt(goal) : open;
  if (!to) return { redirect: `${PAGE}#to` };
  const from = startOf(k, fields);
  // A time still to be given counts for nothing yet.
  const draft: Draft = { ...rest, ...(from ? { from } : {}), to, ...(time ? { when, time } : { when: "0" }) };
  if (from) return { draft };
  await keepDraft(tools, k.country, draft);
  return { redirect: `${PAGE}#from` };
}

/** From, To and when changed: planned at once on the page of all ways (`again`), else only kept. */
async function changed(tools: Tools, k: Kept, draft: Draft, fields: Fields) {
  if (fields.again && draft.from && draft.to) {
    await makePlan(tools, draft);
    return { redirect: WAYS };
  }
  await keepDraft(tools, k.country, draft);
  return { redirect: PAGE };
}

function clamp(value: string | undefined, least: number, most: number, otherwise: number) {
  const n = Math.round(Number(value));
  return value && Number.isFinite(n) ? Math.min(most, Math.max(least, n)) : otherwise;
}

async function goes(tools: Tools, fields: Fields) {
  const out = await setOut(tools, fields);
  if ("redirect" in out) return out;
  await makePlan(tools, out.draft);
  return { redirect: WAYS };
}

export const planActions: Record<string, Doing> = {
  place: async (tools, fields) => {
    const { place = "", end } = fields;
    const spot = onEarth(place);
    if (isSpot(place) && !spot) throw new ArgError(say("Pick a place from the list."));
    if (!place) throw new ArgError(say("Pick a place from the list."));
    const { id, name, at } = stopIn({ ...fields, id: place });
    const detail = fields.detail?.trim().slice(0, 80);
    const picked: End = { name, place: id, at: at ?? spot, ...(detail ? { detail } : {}) };
    const k = await kept(tools);
    return changed(
      tools,
      k,
      { ...(fields.again ? k.draft : k.open), [end === "from" ? "from" : "to"]: picked },
      fields,
    );
  },

  /** From another Connector's page (Travel, for a flight): a place to be at by a time, for the Person to look over. */
  "way-to": async (tools, { place = "", name, day = "", time = "" }) => {
    const at = onEarth(place);
    if (!at || !name || !isDate(day) || !TIME.test(time))
      throw new ArgError(say("Fill in where to go and when."));
    const k = await kept(tools);
    const { from } = k.open;
    const to: End = { name: name.slice(0, 80), place, at };
    return changed(
      tools,
      k,
      { ...(from && from.place !== place ? { from } : {}), to, when: "arrive", day, time },
      {},
    );
  },

  swap: async (tools, fields) => {
    const k = await kept(tools);
    const { from, to, ...rest } = fields.again ? k.draft : freshOf(k.draft, tools.now);
    return changed(tools, k, { ...rest, ...(to ? { from: to } : {}), ...(from ? { to: from } : {}) }, fields);
  },

  /** Now, or a time still to be given in its window. */
  "pick-when": async (tools, { when }) => {
    const k = await kept(tools);
    const { from, to, day, time } = k.open;
    const ends = { ...(from ? { from } : {}), ...(to ? { to } : {}) };
    if (when !== "leave" && when !== "arrive") {
      await keepDraft(tools, k.country, { ...ends, when: "0" });
      return { redirect: PAGE };
    }
    await keepDraft(tools, k.country, {
      ...ends,
      when,
      ...(day ? { day } : {}),
      ...(time ? { time } : {}),
    });
    return { redirect: `${PAGE}#when` };
  },

  /** Beside a journey it is planned again; on the page itself (`main`) it goes as Go does. */
  when: async (tools, { main, when, day, time, ...fields }) => {
    const k = await kept(tools);
    const { from, to } = main ? k.open : k.draft;
    const ends = { ...(from ? { from } : {}), ...(to ? { to } : {}) };
    const timed = when === "leave" || when === "arrive";
    if (timed && !TIME.test(time ?? "")) throw new ArgError(say("Choose a time."));
    const draft: Draft = timed
      ? { ...ends, when, ...(time ? { time } : {}), ...(day && isDate(day) ? { day } : {}) }
      : { ...ends, when: "0" };
    if (!main || !to) return changed(tools, k, draft, { again: "1" });
    await keepDraft(tools, k.country, draft);
    return goes(tools, fields);
  },

  /** Go, to where To says or to a destination. */
  go: goes,

  page: async (tools, { which }) => {
    const { plan, draft } = await kept(tools);
    const cursor = which === "earlier" ? plan?.earlier : plan?.later;
    if (!plan?.fromPlace || !plan.toPlace || !cursor) throw new ArgError(say("Plan the journey again."));
    const end = (now: End | undefined, name: string, place: string) =>
      now?.place === place ? now : { name, place, at: spotIn(place) };
    await makePlan(
      tools,
      {
        from: end(draft.from, plan.from, plan.fromPlace),
        to: end(draft.to, plan.to, plan.toPlace),
        when: plan.when,
        ...(plan.time ? { time: plan.time } : {}),
        ...(plan.day ? { day: plan.day } : {}),
      },
      { page: cursor },
    );
    return { redirect: WAYS };
  },

  /** One vehicle from a stop to its end, as the journey to look at or follow. */
  take: async (tools, fields) => {
    const { store, planner, prices } = tools;
    const { id, name } = stopIn({ ...fields, id: fields.stop ?? "" });
    const journey = rideFrom(
      await planner.trip(field(fields, "trip", say("The ride"), 300)),
      name,
      fields.time ?? "",
    );
    const leg = journey?.legs[0];
    if (!journey || !leg) throw new ArgError(say("Look at the departures again."));
    if (prices) await prices.price([journey]).catch(() => undefined);
    const k = await kept(tools);
    const [from, to]: End[] = [
      { name, place: id },
      { name: leg.to.name, place: leg.to.id ?? `${leg.to.lat},${leg.to.lon}` },
    ];
    if (!from || !to) throw new ArgError(say("Look at the departures again."));
    const plan: LastPlan = {
      from: from.name,
      to: to.name,
      fromPlace: from.place,
      toPlace: to.place,
      ...(k.country ? { country: k.country } : {}),
      when: "0",
      journeys: [journey],
    };
    await Promise.all([
      store.setMemo("plan", JSON.stringify(plan)),
      keepDraft(tools, k.country, { from, to, when: "0" }),
    ]);
    return { redirect: `${PAGE}/way-0` };
  },

  /** How the Person travels: every plan from now on, theirs and their assistant's. */
  travel: async (tools, fields) => {
    const off = KINDS.filter((x) => !fields[`take-${x}`]);
    if (off.length === KINDS.length) throw new ArgError(say("Leave at least one kind on."));
    const travel: Travel = {
      off,
      walk: clamp(fields.walk, 5, 60, 15),
      changes: clamp(fields.changes, 0, 8, 5),
      extra: clamp(fields.extra, 0, 30, 0),
      stepFree: Boolean(fields.stepFree),
    };
    await tools.store.setMemo("travel", JSON.stringify(travel));
    const k = await kept(tools);
    return fields.again ? changed(tools, k, k.draft, fields) : { redirect: PAGE };
  },
};
