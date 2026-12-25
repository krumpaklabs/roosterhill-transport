import { tileOf } from "@roosterhill/connector/testing/tiles";
import { shapesIn } from "@roosterhill/connector/tiles";
import { describe, expect, it, vi } from "vitest";
import type { Leg } from "../../src/journeys/legs";
import { cardMap } from "../../src/look/map/streets";
import { HOME, madeUpPlanner, NOW } from "../made-up";

/** A tile with one line from a corner to the one across and half back, in a layer. */
const tile = (layer: string, kind: string) =>
  tileOf(layer, [
    {
      points: [
        [0, 0],
        [1, 1],
        [0.5, 1],
      ],
      tags: { class: kind },
    },
  ]);

const planner = madeUpPlanner();
const legs = async (): Promise<Leg[]> => {
  const [first] = await planner.plan(HOME.place, "nl-OpenOV_stoparea:utrecht", { at: NOW });
  return first?.legs ?? [];
};

describe("a chat card's map", () => {
  it("reads a tile's lines with their class, and leaves out other layers", () => {
    const both = new Uint8Array([...tile("transportation", "primary"), ...tile("building", "x")]);
    expect(shapesIn(both, ["water", "transportation"])).toEqual({
      transportation: [
        {
          kind: "line",
          class: "primary",
          parts: [
            [
              [0, 0],
              [1, 1],
              [0.5, 1],
            ],
          ],
        },
      ],
    });
  });

  it("stands on the streets where the journey starts, with the stations there", async () => {
    const asked: string[] = [];
    const map = await cardMap(await legs(), planner, async (url) => {
      asked.push(String(url));
      return String(url).endsWith("/planet")
        ? Response.json({ tiles: ["https://tiles.openfreemap.org/planet/today/{z}/{x}/{y}.pbf"] })
        : new Response(tile("transportation", "primary"));
    });
    expect(map.frame?.roads).toMatch(/^M-?\d+ -?\d+l/);
    expect(map.frame?.near.map((s) => s.name)).toContain("Duivendrecht");
    // Squares of the map only: never the place itself.
    expect(asked.length).toBeLessThan(8);
    for (const url of asked.slice(1)) expect(url).toMatch(/\/planet\/today\/\d+\/\d+\/\d+\.pbf$/);
  });

  it("is the way alone when the streets don't come, or what comes is no tile", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const down = await cardMap(await legs(), planner, async () => new Response("", { status: 503 }));
    expect(down.frame).toBeUndefined();
    expect(down.ways.length).toBeGreaterThan(1);
    expect(shapesIn(new Uint8Array([255, 255, 255, 1, 2, 3]), ["water"])).toEqual({});
  });
});
