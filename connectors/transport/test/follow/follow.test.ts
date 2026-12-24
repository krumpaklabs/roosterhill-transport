import { env } from "cloudflare:workers";
import type { PageWindow, PlanFollow } from "@roosterhill/connector";
import { describe, expect, it } from "vitest";
import { liveJourney, stepsOf } from "../../src/follow/follow";
import type { Journey, Leg } from "../../src/journeys/legs";
import { loadPage } from "../../src/load";
import { act } from "../../src/page/actions";
import { transportPage } from "../../src/page/page";
import { freshFor } from "../../src/services/cache";
import { Transitous, TransitousError } from "../../src/services/transitous";
import { transportStoreFor } from "../../src/store";
import { fakeTransitous, GEOCODE, PLAN, STOPTIMES } from "../fake";

// The board's journey: tram 25 to Station Zuid, a walk to track 2, the Sprinter to Diemen Zuid.
const at = (hhmm: string) => `2026-12-22T${hhmm}:00Z`;
const ride = (over: Partial<Leg>): Leg => ({
  mode: "TRAM",
  from: { name: "", time: "" },
  to: { name: "", time: "" },
  stops: [],
  minutes: 8,
  live: true,
  delayMin: 0,
  cancelled: false,
  alerts: [],
  ...over,
});
const TRAM = ride({
  tripId: "t25",
  line: "25",
  headsign: "Muiderpoortstation",
  from: {
    id: "k",
    name: "Amstelveen, Kronenburg",
    time: at("14:18"),
    tz: "Europe/Amsterdam",
    lat: 52.316,
    lon: 4.87,
  },
  to: { id: "z", name: "Amsterdam, Station Zuid WTC-zijde", time: at("14:26"), lat: 52.34, lon: 4.874 },
  stops: [{ name: "Uilenstede", time: at("14:19"), at: { lat: 52.32, lon: 4.87 } }],
});
const WALK = ride({
  mode: "WALK",
  live: false,
  minutes: 3,
  from: { name: "Amsterdam, Station Zuid", time: at("14:26") },
  to: { name: "Amsterdam Zuid", time: at("14:29") },
});
const TRAIN = ride({
  tripId: "spr",
  mode: "REGIONAL_RAIL",
  line: "Sprinter",
  headsign: "Lelystad Centrum",
  minutes: 10,
  from: { name: "Amsterdam Zuid", time: at("14:33"), track: "2" },
  to: { name: "Diemen Zuid", time: at("14:43"), due: at("14:43") },
});
const JOURNEY: Journey = {
  start: at("14:18"),
  end: at("14:43"),
  minutes: 25,
  transfers: 1,
  legs: [TRAM, WALK, TRAIN],
};

describe("a journey's steps", () => {
  it("say what to do next, and what comes after it", () => {
    const steps = stepsOf(JOURNEY);
    expect(steps.map((s) => [s.title, s.detail, s.ahead.map((a) => `${a.time} ${a.text}`)])).toEqual([
      [
        "Tram 25 leaves",
        "From Kronenburg · 15:18",
        ["15:26 Change at Station Zuid", "15:33 Sprinter from track 2", "15:43 Diemen Zuid"],
      ],
      [
        "Get off at Station Zuid",
        "15:26",
        ["15:26 Walk to track 2, 3 min", "15:33 Sprinter to Lelystad Centrum", "15:43 Diemen Zuid"],
      ],
      ["Sprinter from track 2", "3 min walk · 15:33", ["15:43 Diemen Zuid"]],
      ["Get off at Diemen Zuid", "15:43", []],
      ["You have arrived", "25 min · 1 change", []],
    ]);
    expect(steps[0]?.sub).toBe("Arrive 15:43 · on time");
    expect(steps[1]?.calls).toEqual([at("14:19"), at("14:26")]);
    expect(steps[0]?.over?.way).toHaveLength(3);
  });

  it("end with the walk when the journey does", () => {
    const steps = stepsOf({
      ...JOURNEY,
      end: at("14:29"),
      legs: [TRAM, { ...WALK, to: { ...WALK.to, name: "Office", lat: 52.33, lon: 4.87 } }],
    });
    expect(steps.map((s) => s.title)).toEqual([
      "Tram 25 leaves",
      "Get off at Station Zuid",
      "Walk to Office",
      "You have arrived",
    ]);
    expect(steps[1]?.ahead.map((a) => a.text)).toEqual(["Walk 3 min", "Office"]);
  });

  it("warn of a ride that is cancelled, only while it is still to come", () => {
    const steps = stepsOf({ ...JOURNEY, legs: [{ ...TRAM, cancelled: true }, WALK, TRAIN] });
    expect(steps.map((s) => s.warn ?? false)).toEqual([true, false, false, false, false]);
    expect(steps[0]?.sub).toBe("Tram 25 at 15:18 is cancelled");
  });
});

const run = (leg: Leg): Journey => ({ ...JOURNEY, legs: [leg] });

describe("a journey's times now", () => {
  it("come from each vehicle's run, with the walk after a late ride and the change it breaks", async () => {
    const late = run({
      ...TRAM,
      from: { name: "Amstelveen Stadshart", time: at("14:20") },
      to: { name: "Muiderpoortstation", time: at("14:50") },
      stops: [
        { id: "k", name: "Kronenburg", time: at("14:26") },
        { id: "u", name: "Uilenstede", time: at("14:27") },
        { id: "z", name: "Station Zuid", time: at("14:36"), arrives: at("14:35"), track: "C" },
      ],
    });
    const live = await liveJourney(
      {
        trip: async (id) => {
          if (id === "t25") return late;
          throw new TransitousError("No trip");
        },
      },
      { journey: JOURNEY, step: 0 },
    );
    expect(live.legs[0]).toMatchObject({
      delayMin: 8,
      minutes: 9,
      from: { time: at("14:26") },
      to: { time: at("14:35"), track: "C" },
      stops: [{ name: "Uilenstede" }],
    });
    expect(live.legs[1]).toMatchObject({
      from: { time: at("14:35") },
      to: { time: at("14:38"), track: "2" },
    });
    // Its run wasn't found: as it was planned.
    expect(live.legs[2]).toEqual(TRAIN);
    expect(live.start).toBe(at("14:26"));
    const steps = stepsOf(live);
    expect(steps[1]).toMatchObject({ sub: "You may miss Sprinter at 15:33", warn: true });
    // On the Sprinter there is nothing left to miss.
    expect(steps[3]).toMatchObject({ sub: "Arrive 15:43 · on time" });
  });

  it("find a train that was moved to another platform, which is another stop", async () => {
    const train = { ...TRAIN, from: { ...TRAIN.from, id: "r2" }, to: { ...TRAIN.to, id: "d1" } };
    const moved = run({
      ...TRAIN,
      from: { id: "r5", name: "Amsterdam Zuid", time: at("14:39"), track: "5" },
      to: { id: "d1", name: "Diemen Zuid", time: at("14:49") },
    });
    const live = await liveJourney(
      { trip: async () => moved },
      { journey: { ...JOURNEY, legs: [train] }, step: 0 },
    );
    expect(stepsOf(live)[0]).toMatchObject({
      title: "Sprinter from track 5",
      detail: "From Amsterdam Zuid · 14:39",
      sub: "Arrive 14:49 · 6 min late",
    });
  });

  it("leave a ride as planned when its stops aren't on the run", async () => {
    const other = run({
      ...TRAM,
      from: { name: "A", time: at("10:00") },
      to: { name: "B", time: at("11:00") },
    });
    expect((await liveJourney({ trip: async () => other }, { journey: JOURNEY, step: 0 })).legs[0]).toEqual({
      ...TRAM,
    });
  });
});

describe("a ride that is over", () => {
  it("isn't looked up again, and keeps the times it ran at", async () => {
    const asked: string[] = [];
    const trip = async (id: string): Promise<Journey> => {
      asked.push(id);
      throw new TransitousError("No trip");
    };
    const ran = { ...JOURNEY, legs: [{ ...TRAM, delayMin: 4 }, WALK, TRAIN] };
    // On the tram, at the change, and arrived.
    for (const step of [1, 2, 4]) {
      const live = await liveJourney({ trip }, { journey: JOURNEY, step, ran });
      expect(live.legs[0]).toEqual(ran.legs[0]);
    }
    // Getting off the tram is still to come at step 1.
    expect(asked).toEqual(["t25", "spr", "spr"]);
  });

  it("goes by the plan each time, so a slow delay adds up and a cancellation can be taken back", async () => {
    let ran: Journey | undefined;
    for (const [time, cancelled] of [
      ["2026-12-22T14:18:20Z", true],
      ["2026-12-22T14:18:40Z", false],
      ["2026-12-22T14:19:00Z", false],
    ] as const) {
      const now = run({ ...TRAM, cancelled, from: { ...TRAM.from, time } });
      const trip = async (id: string) => {
        if (id === "t25") return now;
        throw new TransitousError("No trip");
      };
      ran = await liveJourney({ trip }, { journey: JOURNEY, step: 0, ran });
    }
    expect(ran?.legs[0]).toMatchObject({ delayMin: 1, cancelled: false });
  });
});

const NOW = new Date("2026-12-21T07:15:00Z");
let n = 0;
const store = () => transportStoreFor(env, `follow${++n}@example.com`);
const planner = () =>
  new Transitous(
    fakeTransitous({ "/api/v1/geocode": GEOCODE, "/api/v6/stoptimes": STOPTIMES, "/api/v6/plan": PLAN })
      .fetcher,
  );
type Store = ReturnType<typeof store>;

const page = async (me: Store, now = NOW) => transportPage(await loadPage(me, planner(), now));
const follow = async (me: Store, now = NOW): Promise<PlanFollow | undefined> => {
  const [map] = (await page(me, now)).blocks;
  return map?.kind === "plan-map" ? map.follow : undefined;
};
const buttons = (w: PageWindow | undefined) =>
  (w?.controls ?? []).flatMap((c) => (c.kind === "button" ? [c] : []));
const press = async (me: Store, action: string, fields: Record<string, string>, now = NOW) =>
  act(me, planner(), action, fields, now);

/** A planned journey, followed with the button in its window. */
async function following() {
  const me = store();
  await press(me, "plan", { from: "Overtoom", fromId: "a:1", to: "Utrecht Centraal", toId: "b:2" });
  const window = (await page(me)).windows?.find((w) => w.id === "journey-0");
  const [save, go] = buttons(window);
  expect([save?.label, go?.label]).toEqual(["Save as route", "Follow"]);
  const fields = go?.form?.fields ?? {};
  expect(await press(me, "follow", fields)).toEqual({ redirect: "/c/transport" });
  return { me, key: fields.key ?? "" };
}

describe("following a journey", () => {
  it("shows its steps over the map without keeping a route, until it is stopped", async () => {
    const { me, key } = await following();
    expect(await me.routes()).toEqual([]);
    expect(await follow(me)).toMatchObject({ key, title: "To Utrecht Centraal", step: 0, all: "#following" });
    expect((await page(me)).windows?.some((w) => w.id === "following")).toBe(true);
    await press(me, "follow-stop", { key: "another" });
    expect(await follow(me)).toBeDefined();
    await press(me, "follow-stop", { key });
    expect(await follow(me)).toBeUndefined();
  });

  it("keeps the step from the device that was there last", async () => {
    const { me, key } = await following();
    const later = new Date(NOW.getTime() + 60_000);
    const step = async (fields: Record<string, string>) => {
      await press(me, "follow-step", { key, ...fields }, later);
      return (await follow(me))?.step;
    };
    expect(await step({ step: "2", at: String(NOW.getTime() + 50_000) })).toBe(2);
    expect(await step({ step: "1", at: String(NOW.getTime() + 40_000) })).toBe(2);
    expect(await step({ step: "99", at: String(NOW.getTime() + 55_000) })).toBe(2);
    expect(await step({ step: "x", at: String(NOW.getTime() + 55_000) })).toBe(2);
    expect(await step({ key: "another", step: "3", at: String(NOW.getTime() + 55_000) })).toBe(2);
    // A clock that runs ahead never locks the step.
    expect(await step({ step: "3", at: "99999999999999" })).toBe(3);
    expect((await follow(me))?.at).toBe(later.getTime());
  });

  it("waits in its own country, and is gone some hours after it ended", async () => {
    const { me } = await following();
    expect(await follow(me, new Date("2026-12-21T10:30:00Z"))).toBeDefined();
    expect(await follow(me, new Date("2026-12-21T11:30:00Z"))).toBeUndefined();
    await me.setCountry("NL");
    await press(me, "plan", { from: "Overtoom", fromId: "a:1", to: "Utrecht Centraal", toId: "b:2" });
    const again = (await page(me)).windows?.find((w) => w.id === "journey-0");
    await press(me, "follow", buttons(again)[1]?.form?.fields ?? {});
    await me.setCountry("RS");
    expect(await follow(me)).toBeUndefined();
    await me.setCountry("NL");
    expect(await follow(me)).toBeDefined();
  });

  it("asks for the kept stops and routes once in five minutes meanwhile, and for no other vehicle", async () => {
    const { me } = await following();
    await me.saveStop({ id: "s:1", name: "Overtoom", lat: 52.36, lon: 4.87 });
    await me.saveRoute({
      name: "Work",
      from: { name: "A", place: "a:1" },
      to: { name: "B", place: "b:2" },
    });
    const fake = fakeTransitous({ "/api/v6/stoptimes": STOPTIMES, "/api/v6/plan": PLAN });
    for (const time of ["16:00", "20:55"])
      await loadPage(me, new Transitous(fake.fetcher), new Date(`2026-12-21T07:${time}Z`));
    const times = fake.asked.flatMap((r) => new URL(r.url).searchParams.get("time") ?? []);
    expect(times.filter((t) => t === "2026-12-21T07:15:00.000Z").length).toBe(4);
    expect(fake.asked.filter((r) => r.url.includes("/trip"))).toEqual([]);
    const fresh = (what: string, time: string) => freshFor(new URL(`https://x/api/v6/${what}?time=${time}`));
    const [gone, now] = [new Date(Date.now() - 180_000).toISOString(), new Date().toISOString()];
    expect([fresh("plan", gone), fresh("stoptimes", gone)]).toEqual([300, 300]);
    expect([fresh("plan", now), fresh("stoptimes", now)]).toEqual([60, 30]);
  });

  it("says the next one to take instead, planned again only after five minutes", async () => {
    const { me, key } = await following();
    // The same journeys, each a quarter of an hour later.
    const later = JSON.parse(
      JSON.stringify(PLAN)
        .replace(/T(\d\d):(\d\d):00Z/g, (_, h, m) => {
          const t = Number(h) * 60 + Number(m) + 15;
          return `T${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}:00Z`;
        })
        .replaceAll('"tripId":"', '"tripId":"later-'),
    );
    const working = fakeTransitous({ "/api/v6/plan": later });
    const step = async (minutes: number, fake = working) => {
      const now = new Date(NOW.getTime() + minutes * 60_000);
      const [map] = transportPage(await loadPage(me, new Transitous(fake.fetcher), now)).blocks;
      const f = map?.kind === "plan-map" ? map.follow : undefined;
      return f?.steps[f.step];
    };
    const first = await step(0);
    expect(first?.next).toMatchObject({ mark: first?.mark, title: "Next one" });
    expect(Date.parse(first?.next?.until ?? "") - Date.parse(first?.until ?? "")).toBe(15 * 60_000);
    await step(1);
    const plans = () => working.asked.filter((r) => r.url.includes("/plan")).length;
    expect(plans()).toBe(1);
    await step(5);
    expect(plans()).toBe(2);
    // On board, it is about the next ride already.
    await press(me, "follow-step", { key, step: "1", at: String(NOW.getTime() + 1) });
    expect((await step(5))?.next).toBeUndefined();
    expect(plans()).toBe(3);
    // Back at the stop, it is there still, while it hasn't left.
    await press(me, "follow-step", { key, step: "0", at: String(NOW.getTime() + 2) });
    expect((await step(6))?.next).toBeDefined();
    expect((await step(60))?.next).toBeUndefined();
    // Transitous away: asked once in five minutes too.
    const away = fakeTransitous({});
    for (const minutes of [70, 71, 72]) await step(minutes, away);
    expect(away.asked.filter((r) => r.url.includes("/plan")).length).toBe(1);
  });

  it("asks to plan again when the plan has changed since, or the journey is long over", async () => {
    const { me, key } = await following();
    expect(await press(me, "follow", { key }, new Date("2026-12-22T07:15:00Z"))).toMatchObject({
      notice: { kind: "error" },
    });
    expect(await press(store(), "follow", { key: "old" })).toEqual({
      notice: { kind: "error", text: "Plan the journey again." },
    });
  });
});
