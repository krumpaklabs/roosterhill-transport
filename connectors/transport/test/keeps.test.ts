import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { LastPlan } from "../src/data";
import { act } from "../src/look/actions";
import { Transitous } from "../src/services/transitous";
import { transportStoreFor } from "../src/store";
import { call } from "../src/tools";
import { fakeTransitous, GEOCODE, PLAN, STOPTIMES } from "./fake";

let n = 0;
/** A fresh Person, their store, and the tools with a stand-in Transitous. */
function person() {
  const email = `keeps${++n}@example.com`;
  const fake = fakeTransitous({
    "/api/v1/geocode": GEOCODE,
    "/api/v5/stoptimes": STOPTIMES,
    "/api/v6/plan": PLAN,
  });
  const planner = new Transitous(fake.fetcher);
  const store = transportStoreFor(env as never, email);
  return {
    store,
    asked: fake.asked,
    run: (tool: string, args: Record<string, unknown> = {}) =>
      call(env as never, { email }, tool, args, planner),
    press: (action: string, fields: Record<string, string>) =>
      act({ store, planner, now: new Date() }, action, fields),
  };
}
const stop = (id: string, country = "NL") => ({ id, name: `Stop ${id}`, lat: 52.3, lon: 4.8, country });
const SPOTS = { from: "52.36,4.87", to: "52.09,5.11" };
const HERE_PLAN = (end: number, from = "Where I am") =>
  JSON.stringify({
    from,
    to: "Work",
    journeys: [
      { start: new Date(end - 3_600_000).toISOString(), end: new Date(end).toISOString(), legs: [] },
    ],
  } as unknown as LastPlan);

describe("what an assistant keeps", () => {
  it("leaves the usual time on a route saved again, and says what the route was", async () => {
    const { store, run } = person();
    await store.saveRoute({
      name: "Work",
      from: { name: "A", place: "a" },
      to: { name: "B", place: "b" },
      leaves: "08:10",
    });
    const { text } = await run("save", { route: { name: "Work", ...SPOTS } });
    expect(text).toContain("It was A to B.");
    expect(text).toContain("08:10");
    expect((await store.routes()).map((r) => [r.from.place, r.leaves])).toEqual([[SPOTS.from, "08:10"]]);
  });

  it("leaves the Person's own name on a stop kept already", async () => {
    const { store, run } = person();
    await store.saveStop({ ...stop("a"), name: "Home" });
    expect((await run("save", { stop: stop("a") })).text).toBe("Kept already, as Home.");
    expect((await store.stops()).map((s) => s.name)).toEqual(["Home"]);
  });

  it("is refused a fifth stop in a country, as the page is, and a 51st route", async () => {
    const { store, run } = person();
    for (const id of ["a", "b", "c", "d"]) await run("save", { stop: stop(id) });
    const fifth = await run("save", { stop: stop("e") });
    expect([fifth.isError, fifth.text]).toEqual([
      true,
      expect.stringContaining("4 stops are kept there already"),
    ]);
    expect(await store.stops()).toHaveLength(4);
    // Another country has its own four.
    expect((await run("save", { stop: stop("f", "RS") })).isError).toBeFalsy();
    const end = { name: "A", place: "a" };
    for (let i = 0; i < 50; i++) await store.saveRoute({ name: `R${i}`, from: end, to: end });
    expect((await run("save", { route: { name: "One more", ...SPOTS } })).isError).toBe(true);
    expect(await store.routes()).toHaveLength(50);
  });
});

describe("what an assistant asks Transitous", () => {
  it("is a hundred journeys a day at most, and the page still plans", async () => {
    const { store, run, asked } = person();
    expect(await store.mayPlan(100, Date.now())).toBe(true);
    const before = asked.length;
    const refused = await run("plan_journey", SPOTS);
    expect([refused.isError, refused.text]).toEqual([true, expect.stringContaining("in a day")]);
    expect(asked).toHaveLength(before);
    // What leaves from the stops is no plan.
    await store.saveStop(stop("nl-a"));
    await store.saveRoute({ name: "Work", from: { name: "A", place: "a" }, to: { name: "B", place: "b" } });
    const soon = JSON.parse((await run("leaving_soon")).text);
    expect([soon.stops.length, soon.routes, soon.note]).toEqual([1, [], expect.stringContaining("today")]);
    expect(await store.mayPlan(1, Date.now() + 86_400_000)).toBe(true);
  });

  it("is only the stops of the country they are in, for what leaves soon", async () => {
    const { store, run, asked } = person();
    await run("save", { country: "Netherlands" });
    for (const id of ["a", "b", "c", "d"]) await store.saveStop(stop(`nl-${id}`));
    for (const id of ["a", "b"]) await store.saveStop(stop(`rs-${id}`, "RS"));
    const { stops } = JSON.parse((await run("leaving_soon")).text);
    expect(stops).toHaveLength(4);
    expect(asked.some((r) => r.url.includes("rs-"))).toBe(false);
  });
});

describe("where a Person was", () => {
  it.each(["Where I am", "Moja lokacija"])(
    "goes by itself with the plan from %s, once that is over",
    async (here) => {
      const { store } = person();
      await store.setMemo("plan", HERE_PLAN(Date.now() + 20 * 3_600_000, here));
      await store.setMemo("draft", JSON.stringify({ from: { name: here, place: "52.36,4.87" } }));
      await runDurableObjectAlarm(store as never);
      // Not before the journey is over.
      expect(await store.memo("plan")).not.toBeNull();
      // A day later, the store's own alarm forgets it, with nobody opening the page.
      await runInDurableObject(store, (_, state) => {
        expect(state.storage.sql.exec("UPDATE setting SET value = '1' WHERE key = 'here'").rowsWritten).toBe(
          1,
        );
      });
      expect(await runDurableObjectAlarm(store as never)).toBe(true);
      expect([await store.memo("plan"), await store.memo("draft")]).toEqual([null, null]);
    },
  );

  it("goes too when an assistant plans from a spot, under whatever name the journey gives it", async () => {
    const { store, run } = person();
    await run("follow_journey", SPOTS);
    expect(await store.memo("plan")).toContain(SPOTS.from);
    await store.setMemo("used", JSON.stringify([{ name: "Overtoom", place: SPOTS.from }]));
    await runInDurableObject(store, (_, state) => {
      state.storage.sql.exec("UPDATE setting SET value = '1' WHERE key = 'here'");
    });
    await store.kept();
    expect([await store.memo("plan"), await store.memo("draft"), await store.memo("used")]).toEqual([
      null,
      null,
      "[]",
    ]);
  });

  it("stays out of a plan between two places, which waits as before", async () => {
    const { store } = person();
    await store.setMemo("plan", HERE_PLAN(Date.now()).replace("Where I am", "Home"));
    expect(await runDurableObjectAlarm(store as never)).toBe(false);
    expect(await store.memo("plan")).not.toBeNull();
  });

  it("goes with a followed journey nobody ended", async () => {
    const { store } = person();
    const end = new Date(Date.now() - 4 * 3_600_000).toISOString();
    const journey = { start: end, end, legs: [], transfers: 0, minutes: 0 };
    await store.follow({ key: "k", journey, step: 0, last: 1, at: 1 } as never);
    expect(await runDurableObjectAlarm(store as never)).toBe(true);
    expect(await store.memo("follow")).toBeNull();
  });

  it("goes from the last used places with the route it was an end of", async () => {
    const { store } = person();
    const [home, work] = [
      { name: "Home", place: "52.3,4.8" },
      { name: "Work", place: "52.4,4.9" },
    ];
    await store.saveRoute({ name: "To work", from: home, to: work });
    await store.saveRoute({ name: "To the gym", from: work, to: { name: "Gym", place: "stop" } });
    await store.setMemo("used", JSON.stringify([home, work]));
    await store.removeRoute("To work", "NL");
    expect(JSON.parse((await store.memo("used")) ?? "[]")).toEqual([work]);
  });
});
