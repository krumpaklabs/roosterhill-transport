import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { loadPage } from "../../src/load";
import { act } from "../../src/page/actions";
import { planMap, stationsIn } from "../../src/page/map";
import { Transitous } from "../../src/services/transitous";
import { transportStoreFor } from "../../src/store";
import { call } from "../../src/tools";
import { fakeTransitous, GEOCODE, PLAN, STOPTIMES } from "../fake";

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

const NOW = new Date("2026-12-21T07:15:00Z");
let n = 0;
const store = () => transportStoreFor(env, `map${++n}@example.com`);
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
const ALL = {
  "/api/v1/geocode": GEOCODE,
  "/api/v6/stoptimes": STOPTIMES,
  "/api/v6/plan": withShapes,
};
const trip = { from: "Overtoom", fromId: "a:1", to: "Utrecht Centraal", toId: "b:2" };

describe("From and To on the map", () => {
  it("hold the last plan, with its journey drawn in the lines' colours and a walk straight and grey", async () => {
    const me = store();
    const { planner } = watched(ALL);
    await act(me, planner, "plan", { ...trip, when: "0" }, NOW);
    const map = planMap(await loadPage(me, planner, NOW));
    expect(map.from).toEqual({ value: "Overtoom", valueId: "a:1", at: { lat: 52.36, lon: 4.87 } });
    expect(map.to.valueId).toBe("b:2");
    expect(map.ways).toEqual([
      { shape: "abc", line: { color: "#004699", ink: "#ffffff" } },
      { between: [{ lat: 52.37, lon: 4.87 }, expect.objectContaining({ lon: 4.87 })] },
      { shape: "abc", line: { color: "#ffc917", ink: "#003082" } },
    ]);
    expect(map.calls.filter((c) => c.change).length).toBeGreaterThan(1);
  });

  it("offer the kept routes, one tap each, until a journey is followed", async () => {
    const me = store();
    const { planner } = watched(ALL);
    const [from, to] = [
      { name: "Overtoom", place: "a:1" },
      { name: "Utrecht Centraal", place: "b:2" },
    ];
    await me.saveRoute({ name: "Work", from, to });
    const { quick } = planMap(await loadPage(me, planner, NOW));
    expect(quick?.map((q) => q.label)).toEqual(["Work"]);
    expect(await act(me, planner, "plan", quick?.[0]?.fields ?? {}, NOW)).toEqual({
      redirect: "/c/transport#journeys",
    });
    const page = await loadPage(me, planner, NOW);
    expect(planMap(page)).toMatchObject({ from: { valueId: "a:1" }, to: { valueId: "b:2" } });
  });

  it("open on the first kept stop, else on the country's busiest city", async () => {
    const me = store();
    const { planner } = watched(ALL);
    expect(planMap(await loadPage(me, planner, NOW)).view.zoom).toBeLessThan(5);
    await me.setCountry("RS");
    expect(planMap(await loadPage(me, planner, NOW))).toMatchObject({
      place: "Serbia",
      view: { lat: 44.813, lon: 20.461 },
    });
    await me.saveStop({ id: "rs-1", name: "Trg Slavija", lat: 44.8, lon: 20.47, country: "RS" });
    expect(planMap(await loadPage(me, planner, NOW)).view).toMatchObject({ lat: 44.8, lon: 20.47 });
  });

  it("leave at a time on From's own clock, tomorrow when it has gone, and say so when there is none", async () => {
    const me = store();
    const { planner, asked } = watched(ALL);
    const at = async (time: string) => {
      const result = await act(me, planner, "plan", { ...trip, when: "leave", time }, NOW);
      const plans = asked.filter((r) => r.url.includes("/plan"));
      return { result, time: new URL(plans.at(-1)?.url ?? "http://x").searchParams.get("time") };
    };
    // The first plan ever made: no earlier one to take the clock from.
    expect((await at("09:30")).time).toBe("2026-12-21T08:30:00.000Z");
    expect((await at("06:00")).time).toBe("2026-12-22T05:00:00.000Z");
    // Neither stop's clock known: no guess, and nothing planned.
    const { planner: blind, asked: none } = watched({ ...ALL, "/api/v6/stoptimes": {} });
    expect(await act(me, blind, "plan", { ...trip, when: "leave", time: "09:30" }, NOW)).toMatchObject({
      notice: { kind: "error" },
    });
    expect(none.some((r) => r.url.includes("/plan"))).toBe(false);
    expect((await at("")).result).toEqual({ notice: { kind: "error", text: "Choose a time." } });
  });

  it("keep the drawing out of what the Agent reads", async () => {
    const { planner } = watched(ALL);
    const answer = await call(
      env,
      { email: `map${++n}@example.com` },
      "plan_journey",
      { from: "a:1", to: "b:2" },
      planner,
    );
    expect(answer.text).toContain("Utrecht Centraal");
    expect(answer.text).not.toMatch(/"shape"|"at"/);
  });
});
