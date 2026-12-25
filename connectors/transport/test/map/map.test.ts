import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { callsOf, stationsIn, viewOf, waysOf } from "../../src/look/map/on-map";
import { Transitous } from "../../src/services/transitous";
import { call } from "../../src/tools";
import { fakeTransitous, GEOCODE, PLAN } from "../fake";

// Around Station Zuid: its trains on two platforms, its metro and its trams, a bus stop, a coach and a dead stop.
const stop = (id: string, name: string, lat: number, lon: number, modes: string[], more = {}) => ({
  stopId: id,
  name,
  lat,
  lon,
  modes,
  importance: 0.1,
  ...more,
});
const AROUND = [
  stop("bus", "Amsterdam, Parnassusweg", 52.3405, 4.865, ["BUS"]),
  stop("tram", "Amsterdam, Station Zuid", 52.3391, 4.8731, ["TRAM"]),
  stop("p1", "Amsterdam Zuid", 52.3389, 4.8728, ["REGIONAL_RAIL"], { parentId: "zuid" }),
  stop("p2", "Amsterdam Zuid", 52.339, 4.8729, ["REGIONAL_RAIL"], { parentId: "zuid" }),
  stop("coach", "Amsterdam", 52.341, 4.88, ["COACH"]),
  stop("dead", "Amsterdam, Oud", 52.341, 4.881, []),
];
const MIN = { lat: 52.331, lon: 4.861 };
const MAX = { lat: 52.349, lon: 4.889 };

const watched = (answers: Record<string, unknown>) => {
  const fake = fakeTransitous(answers);
  return { planner: new Transitous(fake.fetcher), asked: fake.asked };
};

describe("the stations on the map", () => {
  it("are one dot per station, planned from by the station's own id, and only ones to travel from", async () => {
    const { planner, asked } = watched({ "/api/v1/map/stops": AROUND });
    expect(await stationsIn(planner, MIN, MAX, 14)).toEqual([
      { value: "zuid", label: "Amsterdam Zuid", lat: 52.3389, lon: 4.8728 },
      { value: "bus", label: "Parnassusweg", lat: 52.3405, lon: 4.865 },
    ]);
    // Asked on a grid, so moving the map a little finds the same answer in the cache.
    const q = new URL(asked[0]?.url ?? "").searchParams;
    expect([q.get("min"), q.get("max")]).toEqual(["52.3,4.85", "52.35,4.9"]);
  });

  it("are trains and metro alone from further out, and none over a whole country", async () => {
    const { planner, asked } = watched({ "/api/v1/map/stops": AROUND });
    expect((await stationsIn(planner, MIN, MAX, 11)).map((s) => s.value)).toEqual(["zuid"]);
    expect(await stationsIn(planner, MIN, MAX, 10)).toEqual([]);
    expect(await stationsIn(planner, { lat: 50, lon: 3 }, { lat: 54, lon: 7 }, 14)).toEqual([]);
    expect(await stationsIn(planner, { lat: Number.NaN, lon: 3 }, MAX, 14)).toEqual([]);
    expect(asked).toHaveLength(1);
  });
});

const withShapes = {
  itineraries: PLAN.itineraries.map((it) => ({
    ...it,
    legs: it.legs.map((l, i) => ({
      ...l,
      from: { ...l.from, lat: 52.36 + i / 100, lon: 4.87 },
      to: { ...l.to, lat: 52.37 + i / 100, lon: 4.87 },
      ...(l.mode === "WALK" ? {} : { legGeometry: { points: "abc", precision: 6 } }),
    })),
  })),
};

describe("a journey on the map", () => {
  it("is drawn in the lines' colours, with a walk straight and grey", async () => {
    const [journey] = await watched({ "/api/v6/plan": withShapes }).planner.plan("a:1", "b:2");
    const legs = journey?.legs ?? [];
    expect(waysOf(legs)).toEqual([
      { shape: "abc", line: { color: "#004699", ink: "#ffffff" } },
      { between: [{ lat: 52.37, lon: 4.87 }, expect.objectContaining({ lon: 4.87 })] },
      { shape: "abc", line: { color: "#ffc917", ink: "#003082" } },
    ]);
    expect(callsOf(legs).filter((c) => c.change).length).toBeGreaterThan(1);
  });

  it("opens on the first kept stop, else on the country's busiest city, else on Europe", () => {
    expect(viewOf(null, undefined).zoom).toBeLessThan(5);
    expect(viewOf("RS", undefined)).toMatchObject({ lat: 44.813, lon: 20.461 });
    expect(viewOf("RS", { lat: 44.8, lon: 20.47 })).toMatchObject({ lat: 44.8, lon: 20.47 });
  });

  it("keeps the drawing out of what the assistant reads", async () => {
    const { planner } = watched({ "/api/v1/geocode": GEOCODE, "/api/v6/plan": withShapes });
    const me = { email: "map@example.com" };
    const answer = await call(env, me, "plan_journey", { from: "a:1", to: "b:2" }, planner);
    expect(answer.text).toContain("Utrecht Centraal");
    expect(answer.text).not.toMatch(/"shape"|"at"/);
  });
});
