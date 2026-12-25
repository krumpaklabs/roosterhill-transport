import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { inCountry, loadPage } from "../src/load";
import { act } from "../src/look/actions";
import { whenFrom } from "../src/look/fields";
import { clockToday } from "../src/services/clock";
import { Transitous } from "../src/services/transitous";
import { lineColour } from "../src/stations/lines";
import { linesOf, stationOf } from "../src/stations/station";
import { transportStoreFor } from "../src/store";
import { shortName } from "../src/words";
import { fakeTransitous, GEOCODE, PLAN, STOPTIMES, TRIP, ZUID } from "./fake";

/** A stand-in planner that also says what it was asked. */
const watched = (answers: Record<string, unknown>) => {
  const fake = fakeTransitous(answers);
  return { planner: new Transitous(fake.fetcher), asked: fake.asked };
};

let n = 0;
const store = () => transportStoreFor(env, `page${++n}@example.com`);
const planner = (answers: Record<string, unknown> = {}) => new Transitous(fakeTransitous(answers).fetcher);
const ALL = {
  "/api/v1/geocode": GEOCODE,
  "/api/v6/stoptimes": STOPTIMES,
  "/api/v6/plan": PLAN,
  "/api/v6/trip": TRIP,
};
/** 08:16 in Amsterdam: tram 2 left Leidseplein two minutes ago. */
const NOW = new Date("2026-12-21T07:16:00Z");

/** A stop's directions, from what the planner says leaves there. */
const stationAt = async (stopTimes: unknown) => {
  const { departures, tz } = await planner({ "/api/v6/stoptimes": stopTimes }).departures("a");
  return stationOf({ name: "Overtoom", tz, lines: linesOf(departures, NOW), now: NOW, perWay: 4, ways: 4 });
};

describe("a station's departures", () => {
  it("are said with the line, where it goes, the minutes, the ones after and how late", async () => {
    expect(await stationAt(STOPTIMES)).toEqual({
      icon: "tram",
      kinds: [
        {
          label: "Tram",
          live: true,
          directions: [
            // The tram's platform and the stop it calls at next.
            {
              title: "Next stop Dam",
              mark: "B",
              lead: true,
              departures: [
                {
                  mark: { label: "2", line: { color: "#004699", ink: "#ffffff" } },
                  to: "Centraal Station",
                  when: "2",
                  unit: "min",
                  after: "7",
                  late: "3 min late",
                },
              ],
            },
          ],
        },
      ],
    });
  });

  it("are a list per kind, by track or platform", async () => {
    const stop = await stationAt(ZUID);
    expect(stop.icon).toBe("train");
    expect(
      stop.kinds.map((k) => [
        k.label,
        ...k.directions.map((d) => [d.title, d.mark, ...d.departures.map((x) => `${x.mark.label} ${x.to}`)]),
      ]),
    ).toEqual([
      ["Train", ["Track", "1", "IC Venlo"], ["Track", "2", "SPR Utrecht Centraal"]],
      ["Metro", ["To Noord", undefined, "52 Noord"]],
      ["Tram", ["Next stop Prinses Irenestraat", "C", "5 Westergasfabriek"]],
    ]);
  });

  it("are split by platform, each side named by the stop it calls at next", async () => {
    const [tram, later] = STOPTIMES.stopTimes;
    const twoSides = {
      ...STOPTIMES,
      stopTimes: [
        { ...tram, place: { ...tram?.place, track: undefined, stopId: "q-east" } },
        {
          ...later,
          headsign: "Osdorp De Aker",
          displayName: "1",
          routeShortName: "1",
          place: { ...later?.place, track: undefined, stopId: "q-west" },
        },
      ],
    };
    const stop = await stationAt(twoSides);
    // The second doesn't say its next stop, so it goes by where it is bound for.
    expect(stop.kinds[0]?.directions.map((d) => d.title)).toEqual(["Next stop Dam", "To Osdorp De Aker"]);
  });

  it("are a timetable's clock times, when the operator shares no live times", async () => {
    const timetable = { ...STOPTIMES, stopTimes: STOPTIMES.stopTimes.slice(1) };
    const stop = await stationAt(timetable);
    expect(stop.kinds[0]?.live).toBe(false);
    const [tram] = stop.kinds[0]?.directions[0]?.departures ?? [];
    expect(tram).toMatchObject({ when: "08:23" });
    expect(tram).not.toHaveProperty("unit");
    // A line with no colour of its own gets a steady one of its own, not the mode's.
    expect(tram?.mark.line).toEqual(lineColour("TRAM", undefined, undefined, "2"));
    expect(tram?.mark.line).not.toEqual(lineColour("TRAM"));
  });

  it("leaves out what has already gone, and shows each line to each place once with its next two", () => {
    const dep = (line: string, minute: string) => ({
      line,
      mode: "TRAM",
      headsign: "Centraal",
      time: `2026-12-21T07:${minute}:00Z`,
      scheduled: `2026-12-21T07:${minute}:00Z`,
      live: false,
      cancelled: false,
    });
    const lines = linesOf(
      [dep("2", "14"), dep("2", "18"), dep("12", "17"), dep("2", "25"), dep("2", "31"), dep("2", "40")],
      NOW,
    );
    expect(lines.map((l) => [l.first, ...l.later].map((d) => `${d.line} ${d.time.slice(14, 16)}`))).toEqual([
      ["12 17"],
      ["2 18", "2 25", "2 31"],
    ]);
  });

  it("says live per kind, never counts a cancelled one, and keeps the soonest tracks when some are left out", () => {
    const dep = (mode: string, track: string, minute: string, more = {}) => ({
      line: "1",
      mode,
      headsign: "Centraal",
      track,
      time: `2026-12-21T07:${minute}:00Z`,
      scheduled: `2026-12-21T07:${minute}:00Z`,
      live: mode === "RAIL",
      cancelled: false,
      ...more,
    });
    const part = stationOf({
      name: "Utrecht Centraal",
      now: NOW,
      perWay: 3,
      ways: 2,
      lines: linesOf(
        [
          dep("RAIL", "18", "18"),
          dep("RAIL", "18", "28", { cancelled: true }),
          dep("RAIL", "7", "20"),
          dep("RAIL", "18", "38"),
          dep("RAIL", "1", "40"),
          dep("BUS", "A", "21"),
        ],
        NOW,
      ),
    });
    const [train, bus] = part.kinds;
    expect(train?.directions.map((d) => d.mark)).toEqual(["7", "18"]);
    expect(train?.directions[1]?.departures[0]).toMatchObject({ when: "2", after: "22" });
    expect([train?.live, bus?.live]).toEqual([true, false]);
    expect(bus?.directions[0]?.departures[0]?.when).toMatch(/^\d\d:21$/);
  });

  it("have eight different colours for lines 1 to 8, and the operator's own when it sends one", () => {
    const colours = ["1", "2", "3", "4", "5", "6", "7", "8"].map(
      (l) => lineColour("TRAM", undefined, undefined, l).color,
    );
    expect(new Set(colours).size).toBe(8);
    expect(lineColour("BUS", undefined, undefined, "N85")).toEqual(
      lineColour("BUS", undefined, undefined, "N85"),
    );
    expect(lineColour("TRAM")).toEqual({ color: "#2f6fd6", ink: "#ffffff" });
    expect(lineColour("REGIONAL_RAIL")).toEqual({ color: "#ffc917", ink: "#003082" });
    expect(lineColour("BUS", "#ffee00")).toEqual({ color: "#ffee00", ink: "#111111" });
  });
});

describe("what the page is drawn from", () => {
  it("follows the country: its stops, its routes and its last plan", async () => {
    const me = store();
    const p = planner(ALL);
    const route = {
      name: "Home to work",
      from: { name: "Overtoom", place: "a:1" },
      to: { name: "Dam", place: "b:2" },
    };
    await me.setCountry("NL");
    for (const id of ["a", "b", "c", "d"])
      await me.saveStop({ id, name: `Stop ${id}`, lat: 1, lon: 2, country: "NL" });
    await me.saveRoute({ ...route, country: "NL" });
    await me.setMemo(
      "plan",
      JSON.stringify({ from: "Overtoom", to: "Dam", country: "NL", when: "0", journeys: [] }),
    );
    await me.setCountry("RS");
    const serbia = await loadPage(me, p, NOW);
    expect([serbia.stops, serbia.routes, serbia.plan]).toEqual([[], [], null]);
    // The same name in another country is another route.
    await me.saveRoute({ ...route, country: "RS" });
    expect((await loadPage(me, p, NOW)).routes).toHaveLength(1);
    await me.setCountry("NL");
    const back = await loadPage(me, p, NOW);
    expect([back.stops.length, back.routes.length, back.plan?.from]).toEqual([4, 1, "Overtoom"]);
  });

  it("places something kept before countries were by its stop id, but never hides it on a guess", () => {
    const recent = ["NL", "RS"];
    expect(inCountry({ id: "rs-Beograd_1" }, "NL", recent)).toBe(false);
    expect(inCountry({ id: "rs-Beograd_1" }, "RS", recent)).toBe(true);
    // Utrecht Centraal has a German feed's id: the Person doesn't use Germany, so it shows.
    expect(inCountry({ id: "de-DELFI_000008400621" }, "NL", recent)).toBe(true);
    expect(inCountry({ id: "52.1,4.9" }, "NL", recent)).toBe(true);
    expect(inCountry({ id: "rs-Beograd_1" }, null, [])).toBe(true);
  });

  it("asks for a kept route's journeys by the minute, so a second look within it is the same address", async () => {
    const me = store();
    const { planner: p, asked } = watched(ALL);
    await me.saveRoute({
      name: "Home to work",
      from: { name: "Overtoom", place: "a:1" },
      to: { name: "Utrecht Centraal", place: "b:2" },
    });
    const plans = () => asked.filter((r) => r.url.includes("/api/v6/plan")).map((r) => r.url);
    await loadPage(me, p, new Date(NOW.getTime() + 1_234));
    await loadPage(me, p, new Date(NOW.getTime() + 41_987));
    const [first, second] = plans();
    expect(first).toBeDefined();
    expect(second).toBe(first);
    expect(new URL(first ?? "").searchParams.get("time")).toMatch(/:00\.000Z$/);
  });

  it("says so when the planner is down, instead of breaking the page", async () => {
    const me = store();
    await me.saveStop({ id: "a", name: "Overtoom", lat: 1, lon: 2 });
    expect(await loadPage(me, planner(), NOW)).toMatchObject({ down: true, soon: [], boards: [] });
  });

  it("remembers the country chosen, and refuses one it doesn't cover", async () => {
    const me = store();
    const choose = (country: string) =>
      act({ store: me, planner: planner(), now: NOW }, "country", { country });
    await choose("NL");
    expect(await choose("RS")).toEqual({ redirect: "/c/transport" });
    expect(await loadPage(me, planner(), NOW)).toMatchObject({ country: "RS", recent: ["RS", "NL"] });
    expect(await choose("XX")).toMatchObject({ notice: { kind: "error" } });
  });
});

describe("times and names", () => {
  it("read a time to leave or arrive on the place's own clock, tomorrow when it has gone", async () => {
    const when = (fields: { when: string; time: string }, p = planner(ALL)) =>
      whenFrom(p, fields, NOW, { from: "a:1", to: "b:2" });
    expect(await when({ when: "arrive", time: "09:30" })).toMatchObject({
      at: new Date("2026-12-21T08:30:00Z"),
      arriveBy: true,
    });
    expect((await when({ when: "leave", time: "06:00" })).at).toEqual(new Date("2026-12-22T05:00:00Z"));
    // Neither stop's clock known: no guess.
    await expect(when({ when: "leave", time: "09:30" }, planner())).rejects.toThrow("can't be looked up");
    await expect(when({ when: "leave", time: "" })).rejects.toThrow("Choose a time.");
  });

  it("reads a clock time in summer and winter alike", () => {
    expect(clockToday("08:30", "Europe/Belgrade", new Date("2026-07-01T10:00:00Z")).toISOString()).toBe(
      "2026-07-01T06:30:00.000Z",
    );
    expect(clockToday("08:30", "Europe/Belgrade", new Date("2026-12-21T10:00:00Z")).toISOString()).toBe(
      "2026-12-21T07:30:00.000Z",
    );
  });

  it("drops a town in front of a stop's name, but only the journey's own town", () => {
    expect(shortName("Amsterdam, Overtoom")).toBe("Overtoom");
    expect(shortName("Amsterdam, Leidseplein", "Amsterdam, Overtoom")).toBe("Leidseplein");
    expect(shortName("Amstelveen, Oranjebaan", "Amsterdam, Overtoom")).toBe("Amstelveen, Oranjebaan");
    expect(shortName("Trg Slavija")).toBe("Trg Slavija");
  });
});
