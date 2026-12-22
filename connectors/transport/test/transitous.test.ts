import { cachedFetch } from "@roosterhill/connector/cached";
import { describe, expect, it } from "vitest";
import { freshFor } from "../src/cache";
import { Transitous, TransitousError, USER_AGENT } from "../src/transitous";
import { fakeTransitous, GEOCODE, PLAN, STOPTIMES } from "./fake";

describe("the Transitous client", () => {
  it("names the app and a contact in every request, as Transitous asks", async () => {
    const { fetcher, asked } = fakeTransitous({ "/api/v1/geocode": GEOCODE });
    await new Transitous(fetcher).stops("Overtoom");
    expect(asked[0]?.headers.get("User-Agent")).toBe(USER_AGENT);
    expect(USER_AGENT).toMatch(/\+https:\/\//);
  });

  it("lists a stop once, however many times Transitous sends it", async () => {
    const twice = [GEOCODE[0], GEOCODE[0], GEOCODE[1]];
    const { fetcher } = fakeTransitous({ "/api/v1/geocode": twice });
    const stops = await new Transitous(fetcher).stops("Overtoom");
    expect(stops.map((s) => s.id)).toEqual(["nl-OpenOV_stoparea:1", "rs-Beograd_1"]);
  });

  it("finds stops only, and only in the country asked for", async () => {
    const { fetcher, asked } = fakeTransitous({ "/api/v1/geocode": GEOCODE });
    const stops = await new Transitous(fetcher).stops("Overtoom", { country: "nl" });
    expect(new URL(asked[0]?.url ?? "").searchParams.get("type")).toBe("STOP");
    expect(stops).toEqual([
      {
        id: "nl-OpenOV_stoparea:1",
        name: "Overtoom",
        lat: 52.36,
        lon: 4.87,
        country: "NL",
        area: "Amsterdam",
        modes: ["TRAM", "BUS"],
      },
    ]);
  });

  it("gives departures with the live delay, the track and the line's colours", async () => {
    const { fetcher } = fakeTransitous({ "/api/v6/stoptimes": STOPTIMES });
    const { stop, departures } = await new Transitous(fetcher).departures("nl-OpenOV_stoparea:1", 2);
    expect(stop).toBe("Overtoom");
    expect(departures[0]).toMatchObject({
      line: "2",
      mode: "TRAM",
      delayMin: 3,
      track: "B",
      color: "#004699",
    });
    // A timetable time has no delay at all, not a delay of 0.
    expect(departures[1]?.delayMin).toBeUndefined();
    expect(departures.map((d) => d.live)).toEqual([true, false]);
  });

  it("plans journeys leg by leg, with the stops on the way, walks and alerts", async () => {
    const { fetcher, asked } = fakeTransitous({ "/api/v6/plan": PLAN });
    const [journey] = await new Transitous(fetcher).plan("52.36,4.87", "nl-OpenOV_stoparea:9", {
      arriveBy: true,
    });
    expect(new URL(asked[0]?.url ?? "").searchParams.get("arriveBy")).toBe("true");
    expect(journey).toMatchObject({ minutes: 46, transfers: 1 });
    expect(journey?.legs.map((l) => l.mode)).toEqual(["TRAM", "WALK", "RAIL"]);
    expect(journey?.legs[0]).toMatchObject({
      line: "2",
      stops: [{ name: "Leidseplein" }],
      from: { track: "B" },
    });
    expect(journey?.legs[1]).toMatchObject({ line: undefined, meters: 310, minutes: 8 });
    expect(journey?.legs[2]).toMatchObject({ delayMin: 3, alerts: ["Works between Utrecht and Den Bosch"] });
  });

  it("turns a refusal into a clear error", async () => {
    const { fetcher } = fakeTransitous({ "/api/v6/plan": PLAN }, 429);
    await expect(new Transitous(fetcher).plan("1,2", "3,4")).rejects.toThrow(TransitousError);
  });

  it("asks Transitous once when the same question comes again soon", async () => {
    const { fetcher, asked } = fakeTransitous({ "/api/v6/stoptimes": STOPTIMES });
    const cache = await caches.open(`test-${Math.random()}`);
    const planner = new Transitous(cachedFetch(cache, (r) => fetcher(r as Request), freshFor));
    await planner.departures("x", 2);
    const again = await planner.departures("x", 2);
    expect(again.departures).toHaveLength(2);
    expect(asked).toHaveLength(1);
  });
});
