// What Transport puts on Home: the journey planned or followed, today or tomorrow.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { transportHome } from "../../src/look/home";
import type { Tools } from "../../src/look/plan/plans";
import { type SavedRoute, transportStoreFor } from "../../src/store";
import { NOW, type Scene } from "../made-up";
import { person, tap } from "../people";

const ASK = { panels: ["journey" as const], week: "2026-12-21" };

let n = 0;
const me = (scene: Scene = {}) => person(scene, NOW, transportStoreFor(env, `home${++n}@example.com`));

const home = ({ store, planner }: Tools, now: Date) => transportHome(store, planner, ASK, now);

async function planned() {
  const one = await me();
  await tap(one, "route-open", { route: "Work" });
  await tap(one, "go", { route: "Work" });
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

  it("says only where to begin when none is planned", async () => {
    expect(await home(await me(), NOW)).toEqual({
      begin: { label: "Plan a journey", href: "/c/transport" },
    });
  });

  it("puts trouble on a route they take about now before all else, but not one for later", async () => {
    const gone = { cancelled: true as const, notice: { headerText: "No Sprinters until 09:00" } };
    const one = await me({ changes: { "spr-08:12": gone } });
    const needs = async (now = NOW) => (await home(one, now)).needs;
    expect(await needs()).toEqual([
      expect.objectContaining({
        title: "No Sprinters until 09:00",
        note: expect.stringContaining("Work. The Intercity"),
        first: true,
        href: "/c/transport",
      }),
    ]);
    // At its usual time only: a route that leaves at noon isn't asked about at eight.
    const [work] = (await one.store.routes()).filter((r) => r.name === "Work");
    await one.store.saveRoute({ ...(work as SavedRoute), leaves: "12:30" });
    expect(await needs()).toBeUndefined();
  });

  it("still opens when the planner doesn't answer", async () => {
    expect(await home(await me({ down: true }), NOW)).toEqual({
      begin: { label: "Plan a journey", href: "/c/transport" },
    });
  });
});
