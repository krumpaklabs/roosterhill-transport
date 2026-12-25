import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { liveJourney } from "../../src/follow/follow";
import { type Journey, journeyKey, type Leg } from "../../src/journeys/legs";
import { loadPage } from "../../src/load";
import { act } from "../../src/look/actions";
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
    expect(live.legs[0]).toMatchObject({
      from: { track: "5", time: at("14:39") },
      to: { time: at("14:49") },
      delayMin: 6,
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

const follow = async (me: Store, now = NOW) => (await loadPage(me, planner(), now)).follow;
const press = async (me: Store, action: string, fields: Record<string, string>, now = NOW) =>
  act({ store: me, planner: planner(), now }, action, fields);
const place = (end: string, name: string, id: string) => ({ end, name, place: id });

/** A planned journey, followed with the button on its page. */
async function followOne(me: Store) {
  await press(me, "place", place("from", "Overtoom", "a:1"));
  await press(me, "place", place("to", "Utrecht Centraal", "b:2"));
  await press(me, "go", {});
  const plan = JSON.parse((await me.memo("plan")) ?? "null");
  const way = journeyKey(plan.journeys[0], 0);
  expect(await press(me, "follow-way", { way })).toEqual({ redirect: "/c/transport" });
  return way;
}
async function following() {
  const me = store();
  return { me, key: await followOne(me) };
}

describe("following a journey", () => {
  it("goes on without keeping a route, until it is stopped", async () => {
    const { me, key } = await following();
    expect(await me.routes()).toEqual([]);
    expect(await follow(me)).toMatchObject({ key, step: 0 });
    await press(me, "follow-stop", { key: "another" });
    expect(await follow(me)).not.toBeNull();
    await press(me, "follow-stop", { key });
    expect(await follow(me)).toBeNull();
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
    expect(await follow(me, new Date("2026-12-21T10:30:00Z"))).not.toBeNull();
    expect(await follow(me, new Date("2026-12-21T11:30:00Z"))).toBeNull();
    await me.setCountry("NL");
    await followOne(me);
    await me.setCountry("RS");
    expect(await follow(me)).toBeNull();
    await me.setCountry("NL");
    expect(await follow(me)).not.toBeNull();
  });

  it("asks for the kept stops once in five minutes meanwhile, and for no kept route or other vehicle", async () => {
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
    expect(times.filter((t) => t === "2026-12-21T07:15:00.000Z").length).toBe(2);
    expect(fake.asked.filter((r) => /to[Pp]lace=b/.test(r.url))).toEqual([]);
    expect(fake.asked.filter((r) => r.url.includes("/trip"))).toEqual([]);
    const fresh = (what: string, time: string) => freshFor(new URL(`https://x/api/v6/${what}?time=${time}`));
    const [gone, now] = [new Date(Date.now() - 180_000).toISOString(), new Date().toISOString()];
    expect([fresh("plan", gone), fresh("stoptimes", gone)]).toEqual([300, 300]);
    expect([fresh("plan", now), fresh("stoptimes", now)]).toEqual([60, 30]);
  });

  it("asks to plan again when the plan has changed since, or the journey is long over", async () => {
    const { me, key } = await following();
    const again = { notice: { kind: "error", text: "Plan the journey again." } };
    expect(await press(me, "follow-way", { way: key }, new Date("2026-12-22T07:15:00Z"))).toEqual(again);
    expect(await press(store(), "follow-way", { way: "old" })).toEqual(again);
  });
});
