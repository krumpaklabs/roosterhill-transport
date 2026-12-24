import { cachedFetch } from "@roosterhill/connector/cached";
import { describe, expect, it } from "vitest";
import { freshFor } from "../../src/services/cache";
import { Transitous, TransitousError, USER_AGENT } from "../../src/services/transitous";
import { fakeTransitous, GEOCODE, PLAN, STOPTIMES, ZUID } from "../fake";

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

  it("leaves out stops nothing calls at and coach stops that are only a city's name, and puts coach stops last", async () => {
    const stop = (id: string, name: string, modes: string[]) => ({
      ...GEOCODE[0],
      id,
      name,
      modes,
      areas: [{ name: "Rotterdam", adminLevel: 8, default: true }],
    });
    const { fetcher } = fakeTransitous({
      "/api/v1/geocode": [
        stop("city", "Rotterdam", ["COACH"]),
        stop("dead", "Rotterdam Bus Station", []),
        stop("coach", "Rotterdam Central Station", ["COACH"]),
        stop("train", "Rotterdam Centraal", ["REGIONAL_RAIL", "BUS"]),
      ],
    });
    const stops = await new Transitous(fetcher).stops("Rotterdam");
    expect(stops.map((s) => s.id)).toEqual(["train", "coach"]);
    // A real station with its town's name alone stays (Haarlem).
    const haarlem = fakeTransitous({ "/api/v1/geocode": [stop("rail", "Rotterdam", ["REGIONAL_RAIL"])] });
    expect(await new Transitous(haarlem.fetcher).stops("Rotterdam")).toHaveLength(1);
  });

  it("gives all that leaves from a whole station, and only from it", async () => {
    const { fetcher, asked } = fakeTransitous({ "/api/v6/stoptimes": ZUID });
    const { departures } = await new Transitous(fetcher).departures("nl-OpenOV_NL:S:30007273");
    const url = new URL(asked[0]?.url ?? "");
    expect(url.searchParams.get("radius")).toBe("250");
    expect(url.searchParams.get("window")).toBe("3600");
    // The bus stop round the corner isn't Station Zuid, the bus that ends here doesn't leave, and the tram that calls
    // at both sides leaves once, from the one with a platform.
    expect(departures.map((d) => [d.mode, d.line, d.stop, d.track])).toEqual([
      ["REGIONAL_RAIL", "Intercity", "Amsterdam Zuid", "1"],
      ["SUBWAY", "52", "Amsterdam, Station Zuid", undefined],
      ["TRAM", "5", "Amsterdam, Station Zuid WTC-zijde", "C"],
      ["REGIONAL_RAIL", "Sprinter", "Amsterdam Zuid", "2"],
    ]);
    expect(departures[0]).not.toHaveProperty("endsAt");
    expect(departures[2]?.onward?.map((p) => p.name)).toEqual(["Amsterdam, Prinses Irenestraat"]);
  });

  it("keeps a train to another city's Centraal, and leaves out what ends here even at a stop on its own", async () => {
    const at = { lat: 51.924, lon: 4.469 };
    const [train] = ZUID.stopTimes;
    const to = (name: string, lat: number, arrival?: string) => ({
      ...train,
      headsign: name,
      tripId: name,
      tripTo: { name, lat, lon: 4.6 },
      nextStops: [{ name: "Den Haag Centraal", lat: 52.08, lon: 4.32 }],
      place: { ...train?.place, name: "Rotterdam Centraal", arrival },
    });
    const place = { name: "Rotterdam Centraal", ...at };
    const board = (stopTimes: unknown[]) =>
      new Transitous(fakeTransitous({ "/api/v6/stoptimes": { place, stopTimes } }).fetcher).departures("x");
    const come = "2026-12-21T07:15:00Z";
    const tram = { ...to("De Esch", 51.9), place: { ...train?.place, name: "Rotterdam, Centraal" } };
    const { departures } = await board([tram, to("Amsterdam Centraal", 52.37, come)]);
    expect(departures.map((d) => d.headsign)).toEqual(["De Esch", "Amsterdam Centraal"]);
    expect(departures[1]?.onward?.map((p) => p.name)).toEqual(["Den Haag Centraal"]);
    expect((await board([to("Rotterdam Centraal", 51.924, come)])).departures).toEqual([]);
  });

  it("gives departures with the live delay, the track and the line's colours", async () => {
    const { fetcher } = fakeTransitous({ "/api/v6/stoptimes": STOPTIMES });
    const { stop, departures } = await new Transitous(fetcher).departures("nl-OpenOV_stoparea:1");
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
    await planner.departures("x");
    const again = await planner.departures("x");
    expect(again.departures).toHaveLength(2);
    expect(asked).toHaveLength(1);
  });
});
