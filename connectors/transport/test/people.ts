// Made-up people on the new Transport pages, for the drawings and the tests: what they press, and the page they see.
import type { DrawnPage } from "@roosterhill/connector";
import { act } from "../src/look/actions";
import { transportPage } from "../src/look/page";
import type { Tools } from "../src/look/plan/plans";
import { commuter, HOME, madeUpPlanner, madeUpPrices, NOW, type Scene, STOPS } from "./made-up";
import { storeInMemory } from "./memory";

export async function person(scene: Scene = {}, now = NOW, store = storeInMemory()): Promise<Tools> {
  return { store: await commuter(store), planner: madeUpPlanner(scene), now, prices: madeUpPrices };
}

/** What a button of the page does. */
export async function tap(of: Tools, action: string, fields: Record<string, string> = {}) {
  const done = await act(of, action, fields);
  if (!done || done.notice?.kind === "error")
    throw new Error(`${action}: ${done?.notice?.text ?? "not known"}`);
  return done;
}

export async function page(of: Tools, sub?: string): Promise<DrawnPage> {
  const made = await transportPage(of, sub);
  if (!made) throw new Error(`There is no page ${sub}`);
  return made;
}

const stop = (name: string) => ({ name, place: STOPS[name]?.id ?? "" });
/** Where the Person is, as their browser says it. */
export const AT_HOME = { here: HOME.place };
export const FROM_DUIVENDRECHT = { end: "from", at: "", ...stop("Duivendrecht") };
/** There from Duivendrecht with a change in Utrecht. */
export const AIRPORT = {
  name: "Airport",
  to: stop("Schiphol Airport"),
  country: "NL",
};

/** A destination followed; to the airport they set out from Duivendrecht. */
export async function followTo(of: Tools, destination = "Work") {
  if (destination === AIRPORT.name) {
    await of.store.saveDestination(AIRPORT);
    await tap(of, "place", FROM_DUIVENDRECHT);
  }
  await tap(of, "destination-follow", { destination, ...AT_HOME });
}

type At = { step: number; to?: string; now?: Date; full?: boolean; scene?: Scene };

/**
 * A journey followed, at a step. The minutes on it count by the clock of the browser that draws it, so its moments are
 * moved to today's; `full` is one that was started just now, which opens full screen.
 */
export async function following({ step, to = "Work", now = NOW, full = false, scene = {} }: At) {
  const of = await person({});
  await followTo(of, to);
  await of.store.addPushSubscription({ endpoint: "https://push.example/1", p256dh: "", auth: "" });
  const later = { ...of, planner: madeUpPlanner(scene), now };
  const goTo = async (at: number) => {
    const f = JSON.parse((await of.store.memo("follow")) ?? "null");
    await of.store.setMemo("follow", JSON.stringify({ ...f, step: at }));
  };
  // The page was open on the way, so the times a ride had last are known.
  await goTo(Math.max(0, step - 1));
  await page(later);
  await goTo(step);
  const made = await page(later);
  const moved = Date.now() - now.getTime();
  const move = (iso: string) => new Date(Date.parse(iso) + moved).toISOString();
  return JSON.parse(JSON.stringify(made), (key, value) => {
    if (key === "until" && typeof value === "string") return move(value);
    if (key === "calls" && Array.isArray(value) && typeof value[0] === "string") return value.map(move);
    if (key === "follow" && value.steps) return { ...value, at: full ? Date.now() + 1e9 : 0 };
    return value;
  }) as DrawnPage;
}
