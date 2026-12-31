// What Transport puts on Home: the journey planned or followed, today or tomorrow.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { glanceOf } from "../../src/look/glance";
import { transportHome } from "../../src/look/home";
import type { Tools } from "../../src/look/plan/plans";
import { transportStoreFor } from "../../src/store";
import { NOW, type Scene } from "../made-up";
import { AT_HOME, person, tap } from "../people";

const ASK = { panels: ["journey" as const], week: "2026-12-21" };

let n = 0;
const me = (scene: Scene = {}) => person(scene, NOW, transportStoreFor(env, `home${++n}@example.com`));

const home = ({ store }: Tools, now: Date) => transportHome(store, ASK, now);

async function planned() {
  const one = await me();
  await tap(one, "go", { destination: "Work", ...AT_HOME });
  return one;
}

describe("on Home", () => {
  it("has the next journey as a line of the day, and on its own panel with the map", async () => {
    const { today, tomorrow, panels } = await home(await planned(), NOW);
    expect(tomorrow).toBeUndefined();
    expect(today).toEqual([
      expect.objectContaining({
        at: "08:02",
        title: "Leave for your train",
        note: "Sprinter 08:12, track 4",
      }),
    ]);
    const panel = JSON.stringify(panels?.journey);
    expect(panel).toContain("Leave at 08:02 for your train");
    expect(panel).toContain("Sprinter 08:12, track 4, on time");
  });

  it("puts one that leaves after midnight under tomorrow", async () => {
    const evening = new Date("2026-12-23T19:30:00Z");
    const { today, tomorrow } = await home(await planned(), evening);
    expect(today).toBeUndefined();
    expect(tomorrow).toHaveLength(1);
  });

  it("doesn't put one followed for a later day under tomorrow, and names its day", async () => {
    const one = await planned();
    const { journeys } = JSON.parse((await one.store.memo("plan")) ?? "null");
    await one.store.follow({ key: "k", journey: journeys[0], step: 0, last: 3, at: 0 });
    const { today, tomorrow, panels } = await home(one, new Date("2026-12-14T09:50:00Z"));
    expect([today, tomorrow]).toEqual([undefined, undefined]);
    expect(JSON.stringify(panels?.journey)).toMatch(/Thu,? 24 Dec, /);
  });

  it("says only where to begin when none is planned", async () => {
    expect(await home(await me(), NOW)).toEqual({
      begin: { label: "Plan a journey", href: "/c/transport" },
    });
  });

  it("asks nothing about their destinations, only what is planned", async () => {
    const one = await me({ changes: { "spr-08:12": { cancelled: true } } });
    expect(await home(one, NOW)).toEqual({ begin: { label: "Plan a journey", href: "/c/transport" } });
  });
});

describe("in All", () => {
  it("names the ride of the journey planned, by its clock time", async () => {
    expect((await glanceOf((await planned()).store, NOW)).says).toBe("Sprinter 08:12, track 4");
  });

  it("names the day when it isn't today", async () => {
    const evening = new Date("2026-12-23T19:30:00Z");
    expect((await glanceOf((await planned()).store, evening)).says).toBe("Tomorrow, Sprinter 08:12, track 4");
  });

  it("says when they are there once they left with it", async () => {
    const one = await planned();
    const { journeys } = JSON.parse((await one.store.memo("plan")) ?? "null");
    await one.store.follow({ key: "k", journey: journeys[0], step: 0, last: 3, at: 0 });
    const { says, does } = await glanceOf(one.store, new Date(Date.parse(journeys[0].start) + 60_000));
    expect(says).toMatch(/^To .+, there at \d\d:\d\d$/);
    expect(does?.map((d) => d.label)).toEqual(["Continue the journey"]);
  });

  it("says nothing without one, or once it is gone, and never counts their stops", async () => {
    expect((await glanceOf((await me()).store, NOW)).says).toBeUndefined();
    const later = new Date("2026-12-24T20:00:00Z");
    expect((await glanceOf((await planned()).store, later)).says).toBeUndefined();
  });
});
