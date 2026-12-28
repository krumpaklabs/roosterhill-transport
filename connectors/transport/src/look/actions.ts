// The buttons of Transport's pages.
import type { ActionResult } from "@roosterhill/connector";
import { doAction } from "@roosterhill/connector/answer";
import { ArgError } from "@roosterhill/connector/args";
import { countryCode } from "../countries";
import type { Board, Run } from "../data";
import { AHEAD, KINDS } from "../follow/notices";
import { elsewhere, waysThere } from "../load";
import { TransitousError } from "../services/transitous";
import { say } from "../words/words";
import { PAGE, whereOf } from "./bits";
import { type Doing, type Fields, stopIn } from "./doing";
import { whenFrom } from "./fields";
import { followActions } from "./follow/follow-actions";
import { planActions, startOf } from "./plan/plan-actions";
import type { Tools } from "./plan/plans";
import { readKept } from "./read";
import { saveActions } from "./saved/save-actions";
import { checkedOf } from "./saved/trouble";

/** Looking around: these keep only what the next page shows, and the Activity table doesn't list them. */
const looking: Record<string, Doing> = {
  // A station tapped on the map: its window asks whether it is From or To.
  station: async ({ store, now }, fields) => {
    const board: Board = { ...stopIn(fields), asked: now.getTime() };
    await store.setMemo("board", JSON.stringify(board));
    return { redirect: `${PAGE}#station` };
  },

  /** All that leaves from a stop, now, from a moment on (`from`), or at a time of its own clock. */
  board: async ({ store, planner, now }, fields) => {
    const stop = stopIn(fields);
    const { day, time, from } = fields;
    const at = time
      ? (
          await whenFrom(planner, { when: "leave", time, ...(day ? { day } : {}) }, now, {
            from: stop.id,
            to: stop.id,
          })
        ).at
      : new Date(from ?? Number.NaN);
    const board: Board = {
      ...stop,
      ...(Number.isNaN(at.getTime()) ? {} : { from: at.toISOString() }),
      asked: now.getTime(),
    };
    await store.setMemo("board", JSON.stringify(board));
    return { redirect: `${PAGE}#board` };
  },

  run: async ({ store, now }, { trip = "", stop = "", name = "", time = "", line = "", headsign = "" }) => {
    if (!trip || trip.length > 300 || Number.isNaN(Date.parse(time)))
      throw new ArgError(say("Look at the departures again."));
    const run: Run = { trip, stop, name, time, line, headsign, asked: now.getTime() };
    await store.setMemo("run", JSON.stringify(run));
    return { redirect: `${PAGE}#run` };
  },

  /** What goes on along the way to the destinations from where the Person is: looked up at this tap, and kept for its window. */
  disruptions: async ({ store, planner, now }, fields) => {
    const k = await readKept(store, now);
    if (!k.destinations.length) throw new ArgError(say("Add a destination first."));
    const from = startOf(k, fields);
    if (!from) throw new ArgError(say("Choose where to start."));
    const lost: string[] = [];
    const found = await waysThere(
      planner,
      from.place,
      elsewhere(k.destinations, whereOf(from)).filter((d) => d.to.place !== from.place),
      { now, travel: k.travels ? k.travel : undefined },
      (name) => lost.push(name),
    );
    // Without an answer for each, "All clear" would be a guess.
    if (lost.length) throw new ArgError(say("The journey planner can't be reached right now."));
    const checked = { ...checkedOf(found, now), ...(k.country ? { country: k.country } : {}) };
    await store.setMemo("disruptions", JSON.stringify(checked));
    return { redirect: `${PAGE}#disruptions` };
  },
};

const setting: Record<string, Doing> = {
  country: async ({ store }, { country = "" }) => {
    const code = countryCode(country);
    if (!code) throw new ArgError(say("Choose a country from the list."));
    await store.setCountry(code);
    return { redirect: PAGE };
  },

  tell: async ({ store }, { kind, on }) => {
    const known = KINDS.find((k) => k === kind);
    if (!known) throw new ArgError(say("That isn't something to be told of."));
    await store.tell(known, on === "1");
    return { redirect: `${PAGE}#tell` };
  },

  /** How long before a ride leaves to say so. */
  "tell-ahead": async ({ store }, { ahead }) => {
    const minutes = AHEAD.find((m) => String(m) === ahead);
    if (!minutes) throw new ArgError(say("Choose a time."));
    await store.tellAhead(minutes);
    return { redirect: `${PAGE}#tell` };
  },

  "country-auto": async ({ store }, { on }) => {
    await store.setMemo("auto", JSON.stringify(on === "1"));
    return { redirect: `${PAGE}#country` };
  },
};

const ACTIONS: Record<string, Doing> = {
  ...looking,
  ...setting,
  ...planActions,
  ...saveActions,
  ...followActions,
};

/** Those that change nothing the Person keeps: `looks` in the Hub's list of Connectors. */
export const LOOKS = [...Object.keys(looking), "pick-when", "place", "swap", "page", "stop-find"];

/** What the page says when the journey planner fails. */
const planner = (error: unknown) => {
  if (error instanceof TransitousError) return error.message;
  return error instanceof TypeError ? say("The journey planner can't be reached right now.") : undefined;
};

/** Does what a button asks. Anything it couldn't do comes back as a line on the page. */
export const act = (tools: Tools, action: string, fields: Fields): Promise<ActionResult> =>
  doAction(ACTIONS, tools, action, fields, planner);
