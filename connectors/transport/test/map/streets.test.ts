import { describe, expect, it, vi } from "vitest";
import type { Leg } from "../../src/journeys/legs";
import { cardMap } from "../../src/look/map/streets";
import { shapesIn } from "../../src/look/map/tiles";
import { HOME, madeUpPlanner, NOW } from "../made-up";

const words = (s: string) => [...new TextEncoder().encode(s)];
const size = (n: number): number[] => (n < 128 ? [n] : [(n % 128) + 128, ...size(Math.floor(n / 128))]);
const part = (no: number, bytes: number[]) => [no * 8 + 2, ...size(bytes.length), ...bytes];
const zigzag = (n: number) => size(n < 0 ? -n * 2 - 1 : n * 2);
/** A tile with one line from a corner to the one across, in a layer. */
const tile = (layer: string, kind: string) =>
  new Uint8Array(
    part(3, [
      ...part(1, words(layer)),
      ...part(2, [
        ...part(2, [0, 0]),
        ...[3 * 8, 2],
        ...part(4, [
          9,
          ...zigzag(0),
          ...zigzag(0),
          18,
          ...zigzag(4096),
          ...zigzag(4096),
          ...zigzag(-2048),
          ...zigzag(0),
        ]),
      ]),
      ...part(3, words("class")),
      ...part(4, part(1, words(kind))),
      ...[5 * 8, ...size(4096)],
    ]),
  );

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
