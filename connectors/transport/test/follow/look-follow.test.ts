import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { nextOnes } from "../../src/follow/next-one";
import { notices } from "../../src/follow/notices";
import { followJourney, planJourney } from "../../src/journeys/journey-tools";
import type { Leg } from "../../src/journeys/legs";
import { act } from "../../src/look/actions";
import { stepCount, stepsFor } from "../../src/look/follow/steps";
import type { Tools } from "../../src/look/plan/plans";
import { transportStoreFor } from "../../src/store";
import { at, HOME, madeUpPlanner, NOW, type Scene, STOPS } from "../made-up";
import { followTo, page, person, tap } from "../people";

// Following a journey on the pages: its steps, what they say when a ride changes, and the six switches.

let n = 0;
const me = () => person({}, NOW, transportStoreFor(env, `look-follow${++n}@example.com`));
const followed = async (of: Tools) => JSON.parse((await of.store.memo("follow")) ?? "null");
const moment = (clock: string) => new Date(at(clock));

/** The steps as the page has them at a moment, of a journey followed. */
async function steps(scene: Scene, clock: string, to = "Work", of?: Tools) {
  const who = of ?? (await me());
  if (!of) await followTo(who, to);
  await page({ ...who, planner: madeUpPlanner(scene), now: moment(clock) });
  const f = await followed(who);
  return stepsFor({ ...f, planned: f.journey, journey: f.ran }, moment(clock));
}

describe("the steps", () => {
  it("start with leaving home, and count what the page shows", async () => {
    const of = await me();
    await followTo(of);
    const f = await followed(of);
    expect(f).toMatchObject({ lead: true, start: "Home", step: 0 });
    const made = await steps({}, "07:50", "Work", of);
    expect(made.map((s) => s.title)).toEqual([
      "Leave home",
      "Sprinter leaves",
      "Get off at Utrecht Centraal",
      "Utrecht Centraal",
    ]);
    expect(made).toHaveLength(f.last + 1);
    expect(made).toHaveLength(stepCount(f.journey));
    expect(made.at(-1)?.head).toBe("You are there");
  });

  it("name the day of a journey that isn't today's", async () => {
    const of = await me();
    await followTo(of);
    const f = await followed(of);
    const sub = (now: string) =>
      stepsFor({ ...f, planned: f.journey, journey: f.journey }, new Date(now))[0]?.sub;
    expect(sub("2026-12-24T06:50:00Z")).toMatch(/^Arrive \d/);
    expect(sub("2026-12-23T09:50:00Z")).toMatch(/^Tomorrow, arrive \d/);
    expect(sub("2026-12-14T09:50:00Z")).toMatch(/^Thu,? 24 Dec, arrive \d/);
  });

  it("say what to do about a ride that is late, moved or gone", async () => {
    const [late] = (await steps({ changes: { "spr-08:12": { late: 6 } } }, "08:01")).slice(1);
    expect(late).toMatchObject({ title: "Sprinter leaves 08:18", note: "Track 4, 6 min late" });
    const [moved] = (await steps({ changes: { "spr-08:12": { track: "5" } } }, "08:01")).slice(1);
    expect(moved).toMatchObject({ title: "Now from track 5", note: "Was track 4" });
    const [gone] = (await steps({ changes: { "spr-08:12": { cancelled: true } } }, "08:01")).slice(1);
    expect(gone).toMatchObject({ title: "Take the Intercity", instead: { label: "Take this one" } });
  });

  it("name a quicker one than the late ride", async () => {
    const of = await me();
    await followTo(of);
    const f = await followed(of);
    const sooner = f.journey.legs[1] as Leg;
    const ride = {
      ...sooner,
      tripId: "other",
      line: "Intercity",
      from: { ...sooner.from, time: at("08:17") },
    };
    const legs = f.journey.legs.map((l: Leg, i: number) =>
      i === 1
        ? { ...l, delayMin: 6, from: { ...l.from, time: at("08:18") }, to: { ...l.to, time: at("08:42") } }
        : l,
    );
    const next = [{ leg: 1, asked: 0, found: [{ ride, arrives: at("08:40") }] }];
    const [, on] = stepsFor(
      { key: f.key, planned: f.journey, journey: { ...f.journey, legs, end: at("08:42") }, next, lead: true },
      moment("08:09"),
    );
    expect(on?.next).toMatchObject({ title: "Quicker: Intercity" });
  });

  it("warn of a change that is too short, and give the two that go on from one that isn't", async () => {
    const [, , change] = await steps({}, "08:10", "Airport");
    expect(change).toMatchObject({ title: "Change at Utrecht Centraal", note: "Walk to track 1, 3 min" });
    expect(change?.ahead[0]).toMatchObject({ text: "Walk to track 1", time: "3 min" });
    const [, , tight] = await steps({ changes: { "spr-schiphol": { late: 3 } } }, "08:10", "Airport");
    expect(tight).toMatchObject({ title: "You may miss the 08:41", sub: "Arrive 08:55, if you make it" });
  });
});

describe("a ride that doesn't go", () => {
  it("is taken over by the one that is offered, and by nothing else", async () => {
    const of = await me();
    const [, gone] = await steps({ changes: { "spr-08:12": { cancelled: true } } }, "08:01").then(
      async (s) => s,
    );
    await followTo(of);
    const { key } = await followed(of);
    const send = gone?.instead?.send.fields as Record<string, string>;
    const later = { ...of, now: moment("08:01") };
    expect((await act(later, "follow-take", { ...send, key: "other" }))?.notice?.kind).toBe("error");
    expect((await act(later, "follow-take", { ...send, key, line: "Metro" }))?.notice?.kind).toBe("error");
    await tap(later, "follow-take", { ...send, key });
    const f = await followed(of);
    expect(f.key).toBe(key);
    expect(f.journey.legs.filter((l: Leg) => l.mode !== "WALK").map((l: Leg) => l.line)).toEqual([
      "Intercity",
    ]);
    expect(f.last).toBe(stepCount(f.journey) - 1);
    // A page drawn before it, still on its way with the old journey's times, changes nothing.
    await of.store.followNow(key, { ...f.journey, legs: [...f.journey.legs, ...f.journey.legs] });
    expect((await followed(of)).ran).toBeUndefined();
  });

  it("is looked for as the Person travels: step-free stays step-free", async () => {
    const of = await me();
    await followTo(of);
    const asked: unknown[] = [];
    const travel = { off: [], walk: 15, changes: 5, extra: 0, stepFree: true };
    const planner = {
      plan: async (_: string, __: string, opts: { travel?: unknown }) => {
        asked.push(opts.travel);
        return [];
      },
    };
    await nextOnes(planner, await followed(of), NOW, travel);
    expect(asked).toEqual([travel]);
  });
});

describe("the six switches", () => {
  it("leave out only the kind that is off, for every journey", async () => {
    const of = await me();
    await followTo(of);
    const f = await followed(of);
    const ran = {
      ...f.journey,
      legs: f.journey.legs.map((l: Leg, i: number) =>
        i === 1 ? { ...l, from: { ...l.from, track: "5" }, delayMin: 6 } : l,
      ),
    };
    const kinds = async () =>
      notices({ ...f, ran }, moment("08:08"), { quiet: await of.store.muted() }).map((d) => d.kind);
    const all = await kinds();
    expect(all).toEqual(expect.arrayContaining(["track", "late", "soon"]));
    await tap(of, "tell", { kind: "track", on: "0" });
    expect(await of.store.muted()).toEqual(["track"]);
    expect(await kinds()).toEqual(all.filter((k) => k !== "track"));
    await tap(of, "tell", { kind: "track", on: "1" });
    expect(await kinds()).toEqual(all);
    expect((await act(of, "tell", { kind: "everything", on: "0" }))?.notice?.kind).toBe("error");
  });

  it("say nothing where no journey is followed", async () => {
    const of = await me();
    await of.store.tell("late", true);
    expect(await of.store.nextLook()).toBeNull();
  });
});

describe("an assistant that follows for the Person", () => {
  it("follows the journey that starts then, and no other", async () => {
    const of = await me();
    const asking = { store: of.store, planner: of.planner, now: NOW, isNew: true };
    const to = "Utrecht Centraal";
    const plan = JSON.parse((await planJourney(asking, { from: "Home", to })).text);
    await followJourney(asking, { from: "Home", to, start: at("08:12") });
    const f = await followed(of);
    expect(f.journey.legs.at(-1).line).toBe("Intercity");
    expect(f.lead).toBe(true);
    expect(plan.journeys.length).toBeGreaterThan(1);
    await expect(followJourney(asking, { from: "Home", to, start: at("08:13") })).rejects.toThrow(
      "No journey starts",
    );
  });

  it("writes plain words in the chat, never a stop's code", async () => {
    const of = await me();
    const asking = { store: of.store, planner: of.planner, now: NOW, isNew: true };
    const { card } = await planJourney(asking, { from: "Home", to: "Utrecht Centraal", all: true });
    const asks = [...JSON.stringify(card).matchAll(/"ask":"([^"]*)"/g)].map((m) => m[1]);
    expect(asks.length).toBeGreaterThan(0);
    for (const said of asks) expect(said).not.toMatch(/nl-|OpenOV|\d+\.\d{3}/);
  });
});

describe("following to a thing on a trip", () => {
  const place = "52.3389,4.873";
  const to = { from: HOME.place, start: "Your stay", place, name: "A tower" };
  /** The tower stands beside the station, for the made-up planner. */
  const tourist = async () => {
    const of = await me();
    const ways = of.planner.ways.bind(of.planner);
    of.planner.ways = (from, end, how) =>
      ways(from, end === place ? (STOPS["Station Zuid"]?.id ?? "") : end, how);
    return of;
  };

  it("follows the way that was looked at, and asks again when it isn't there", async () => {
    const of = await tourist();
    await tap(of, "follow-to", { ...to, lines: "50" });
    const f = await followed(of);
    expect(f).toMatchObject({ start: "Your stay" });
    expect(f.journey.legs.some((l: Leg) => l.line?.includes("50"))).toBe(true);
    const other = await tourist();
    await tap(other, "follow-to", { ...to, lines: "Metro 99" });
    expect(await followed(other)).not.toBeNull();
  });

  it("takes only places on earth", async () => {
    const of = await me();
    for (const place of ["", "91,5", "Dom", "1,2,3"]) {
      const { notice } = (await act(of, "follow-to", { ...to, place, lines: "" })) ?? {};
      expect(notice?.kind).toBe("error");
    }
    expect(await followed(of)).toBeNull();
  });
});
