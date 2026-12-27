import type { WaysAsk } from "@roosterhill/connector/ways";
import { describe, expect, it, vi } from "vitest";
import { pointsIn, waysFor } from "../../src/journeys/for-travel";
import { Transitous } from "../../src/services/transitous";
import { fakeTransitous } from "../fake";

// The way to a place on a trip, as Travel asks for it: nothing about the Person goes along, and it is on the clock there.

const NOW = new Date("2027-05-06T08:00:00Z");
const ask: WaysAsk = {
  from: { lat: 44.801_234_5, lon: 20.476_543_2 },
  to: { lat: 44.8231, lon: 20.4501 },
  when: { day: "2027-05-08", time: "10:00", arrive: true },
};
const end = (time: string, key: string): Record<string, string | number> => ({
  name: "Slavija",
  lat: 44.8,
  lon: 20.47,
  tz: "Europe/Belgrade",
  [key]: time,
});
const leg = (mode: string, from: string, to: string, line?: string) => ({
  starts: from,
  ends: to,
  mode,
  ...(line ? { routeShortName: line } : {}),
  from: end(from, "departure"),
  to: { ...end(to, "arrival"), lat: 44.82, lon: 20.45 },
  duration: (Date.parse(to) - Date.parse(from)) / 1000,
});
const trip = (...legs: ReturnType<typeof leg>[]) => {
  const [start, finish] = [legs[0]?.starts ?? "", legs.at(-1)?.ends ?? ""];
  const duration = (Date.parse(finish) - Date.parse(start)) / 1000;
  return { startTime: start, endTime: finish, duration, transfers: 0, legs };
};
const at = (time: string) => `2027-05-08T${time}:00Z`;
const TRAM = (a: string, b: string, c: string) =>
  trip(leg("WALK", at(a), at(b)), leg("TRAM", at(b), at(c), "2"));
const answers = {
  "/api/v6/stoptimes": { place: { name: "Slavija", tz: "Europe/Belgrade" }, stopTimes: [] },
  "/api/v6/plan": {
    direct: [trip(leg("WALK", at("07:35"), at("08:00")))],
    itineraries: [TRAM("07:20", "07:23", "07:37"), TRAM("07:41", "07:44", "07:53")],
  },
};

async function asked(what: WaysAsk, given: Record<string, unknown> = answers) {
  const fake = fakeTransitous(given);
  return { found: await waysFor(new Transitous(fake.fetcher), what, NOW), asked: fake.asked };
}

describe("the ways to a place on a trip", () => {
  it("say what to take, when to leave and when one is there, on the clock there", async () => {
    const { found } = await asked(ask);
    expect(found?.usual).toBeUndefined();
    const [tram, walk, ...more] = found?.ways ?? [];
    // Of two trams of the same line the last to leave.
    expect(tram).toMatchObject({
      by: "tram",
      rides: [{ by: "tram", line: "2" }],
      minutes: 12,
      leaves: "09:41",
      arrives: "09:53",
      first: 3,
    });
    expect(walk).toMatchObject({ by: "walk", rides: [], minutes: 25, leaves: "09:35" });
    expect(more).toEqual([]);
  });

  it("are asked with two spots to four decimals and a time, and nothing else", async () => {
    const { asked: calls } = await asked(ask);
    const plan = new URL(calls.at(-1)?.url ?? "");
    expect(Object.fromEntries(plan.searchParams)).toMatchObject({
      fromPlace: "44.8012,20.4765",
      toPlace: "44.8231,20.4501",
      time: "2027-05-08T08:00:00.000Z",
      arriveBy: "true",
    });
    expect(calls.map((c) => c.url).join()).not.toContain("44.80123");
  });

  it("are those of the same weekday soon when the day is far ahead", async () => {
    const { found, asked: calls } = await asked({
      ...ask,
      when: { day: "2027-07-10", time: "10:00", arrive: true },
    });
    expect(found?.usual).toBe(true);
    const time = new Date(new URL(calls.at(-1)?.url ?? "").searchParams.get("time") ?? "");
    expect(time.getUTCDay()).toBe(6);
    expect(time.getTime() - NOW.getTime()).toBeLessThan(8 * 86_400_000);
    expect(time.getTime()).toBeGreaterThan(NOW.getTime());
  });

  it("are none for what isn't a place or a day, and when the planner doesn't answer", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const wrong of [
      { ...ask, to: { lat: 120, lon: 3 } },
      { ...ask, from: { lat: Number.NaN, lon: 3 } },
      { ...ask, when: { day: "soon", time: "10:00", arrive: true } },
    ]) {
      const { found, asked: calls } = await asked(wrong);
      expect(found).toBeNull();
      expect(calls).toHaveLength(0);
    }
    expect((await asked(ask, {})).found).toBeNull();
  });
});

it("a line's points are read from Google's code", () => {
  expect(pointsIn("_izlhA~rlgdF_{geC~ywl@")).toEqual([
    [-120.2, 38.5],
    [-120.95, 40.7],
  ]);
});
