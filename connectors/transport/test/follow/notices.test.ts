// Notifications while a journey is followed: what each moment says, once, and who they go to.
import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Following } from "../../src/data";
import { type Due, lookAgain, notices, wantsNext } from "../../src/follow/notices";
import type { Leg } from "../../src/journeys/legs";
import { act } from "../../src/look/actions";
import { Transitous } from "../../src/services/transitous";
import { transportStoreFor } from "../../src/store";
import { fakeTransitous } from "../fake";

const at = (hhmm: string) => `2026-12-22T${hhmm}:00Z`;
const leg = (over: Partial<Leg>): Leg => ({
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
const TRAM = leg({
  line: "25",
  tripId: "t25",
  from: { id: "k", name: "Amstelveen, Kronenburg", time: at("14:18"), tz: "Europe/Amsterdam" },
  to: { id: "z", name: "Amsterdam, Station Zuid", time: at("14:26") },
  stops: [{ name: "Uilenstede", time: at("14:20") }],
});
const WALK = leg({
  mode: "WALK",
  minutes: 3,
  from: { name: "Station Zuid", time: at("14:26") },
  to: { name: "Amsterdam Zuid", time: at("14:29") },
});
const TRAIN = leg({
  mode: "REGIONAL_RAIL",
  line: "Sprinter",
  tripId: "spr",
  from: { id: "az", name: "Amsterdam Zuid", time: at("14:33"), track: "2" },
  to: { id: "d", name: "Diemen Zuid", time: at("14:43") },
});
const journey = (...legs: Leg[]) => ({
  start: at("14:18"),
  end: at("14:43"),
  minutes: 25,
  transfers: 1,
  legs,
});
const FOLLOWING: Following = {
  key: "k",
  journey: journey(TRAM, WALK, TRAIN),
  step: 0,
  last: 4,
  at: 0,
  next: [
    {
      leg: 0,
      asked: 0,
      found: [
        { ride: { ...TRAM, tripId: "b", from: { ...TRAM.from, time: at("14:28") } }, arrives: at("14:58") },
      ],
    },
    {
      leg: 2,
      asked: 0,
      found: [
        { ride: { ...TRAIN, tripId: "c", from: { ...TRAIN.from, time: at("14:48") } }, arrives: at("14:58") },
      ],
    },
  ],
};
const said = (due: Due[]) => due.map((d) => [d.notice.title, d.notice.body]);

describe("what a followed journey says", () => {
  it("speaks up at each moment of it, once, with nobody pressing Next", () => {
    let f = FOLLOWING;
    const heard: Record<string, string[]> = {};
    for (let m = 5; m < 50; m++) {
      const now = new Date(Date.parse(at("14:00")) + m * 60_000);
      for (const d of notices(f, now)) {
        heard[`14:${String(m).padStart(2, "0")}`] = [d.notice.title, d.notice.body];
        f = { ...f, told: { ...f.told, ...d.told } };
      }
    }
    expect(heard).toEqual({
      "14:13": ["Tram 25 leaves in 5 min", "Kronenburg, 15:18, then 15:28"],
      "14:22": ["Get off at the next stop", "Station Zuid at 15:26, then walk 3 min to track 2"],
      // The next two from the station reached: no "leaves in 5 min" right after it.
      "14:26": ["Sprinter at 15:33, then 15:48", "Amsterdam Zuid, track 2"],
      "14:39": ["Get off at the next stop", "Diemen Zuid at 15:43"],
    });
  });

  it("tells of a delay, another track and a cancellation, again only when they change", () => {
    const now = new Date(at("14:05"));
    const ran = (tram: Partial<Leg>, train: Partial<Leg> = {}) => ({
      ...FOLLOWING,
      ran: journey({ ...TRAM, ...tram }, WALK, { ...TRAIN, ...train }),
    });
    const late = ran({ delayMin: 2, from: { ...TRAM.from, time: at("14:20") } });
    expect(said(notices(late, now))).toEqual([["Tram 25 is 2 min late", "Kronenburg, now 15:20"]]);
    const told = notices(late, now)[0]?.told;
    expect(notices({ ...late, told }, now)).toEqual([]);
    expect(notices({ ...ran({ delayMin: 3 }), told }, now)).toEqual([]);
    expect(said(notices({ ...ran({}), told }, now))).toEqual([
      ["Tram 25 is on time again", "Kronenburg, now 15:18"],
    ]);

    const moved = ran({}, { from: { ...TRAIN.from, track: "4" } });
    expect(said(notices(moved, now))).toEqual([
      ["Sprinter now leaves from track 4", "Amsterdam Zuid, 15:33, was track 2"],
    ]);
    expect(notices({ ...moved, told: { "track-2": "4" } }, now)).toEqual([]);

    // The most pressing first.
    const gone = ran({ cancelled: true }, { from: { ...TRAIN.from, track: "4" } });
    expect(said(notices(gone, now))[0]).toEqual([
      "Tram 25 is cancelled",
      "Kronenburg, 15:18. Next one 15:28, arrive 15:58",
    ]);
  });

  const run = (tram: Partial<Leg>, train: Partial<Leg> = {}, next = FOLLOWING.next): Following => ({
    ...FOLLOWING,
    next,
    ran: journey({ ...TRAM, ...tram }, WALK, { ...TRAIN, ...train }),
  });
  const titles = (f: Following, hhmm: string) => said(notices(f, new Date(at(hhmm))));

  it("gives the next two when the ride after a change is missed or cancelled, and doesn't board it", () => {
    const slow = { delayMin: 9, to: { ...TRAM.to, time: at("14:35") } };
    const heard = { "late-0": 9 };
    expect(titles({ ...run(slow), told: heard }, "14:35")).toEqual([
      ["Sprinter at 15:48", "Amsterdam Zuid, track 2, the 15:33 has left"],
    ]);
    expect(titles({ ...run(slow), told: { ...heard, "change-2": 1 } }, "14:39")).toEqual([]);
    // Unless they say they are on it.
    expect(titles({ ...run(slow), told: heard, step: 3 }, "14:39")).toEqual([
      ["Get off at the next stop", "Diemen Zuid at 15:43"],
    ]);
    const none = { ...run({}, { cancelled: true }), told: { "cancelled-2": 1 } };
    expect(titles(none, "14:26")).toEqual([
      ["Sprinter at 15:48", "Amsterdam Zuid, track 2, the 15:33 is cancelled"],
    ]);
  });

  it("stays at the first stop when its ride is cancelled", () => {
    expect(titles({ ...run({ cancelled: true }), told: { "cancelled-0": 1 } }, "14:26")).toEqual([]);
  });

  it("says a ride leaves early, and says when it leaves again after a long delay", () => {
    expect(titles(run({ delayMin: -2, from: { ...TRAM.from, time: at("14:16") } }), "14:05")).toEqual([
      ["Tram 25 leaves 2 min early", "Kronenburg, now 15:16"],
    ]);
    const told = notices(FOLLOWING, new Date(at("14:13")))[0]?.told;
    const held = run({ delayMin: 15, from: { ...TRAM.from, time: at("14:33") } });
    expect(titles({ ...held, told: { ...told, "late-0": 15 } }, "14:28")).toEqual([
      ["Tram 25 leaves in 5 min", "Kronenburg, 15:33"],
    ]);
  });

  it("says it leaves as long before as the Person chose", () => {
    const heard = (ahead: number, hhmm: string) =>
      said(notices(FOLLOWING, new Date(at(hhmm)), { ahead })).map(([title]) => title);
    expect([heard(15, "14:02"), heard(15, "14:03")]).toEqual([[], ["Tram 25 leaves in 15 min"]]);
    expect([heard(2, "14:15"), heard(2, "14:16")]).toEqual([[], ["Tram 25 leaves in 2 min"]]);
    const look = (ahead: number, hhmm: string) =>
      new Date(lookAgain(FOLLOWING, new Date(at(hhmm)), ahead) ?? 0).toISOString();
    expect(look(60, "13:17")).toBe("2026-12-22T13:18:00.000Z");
    // Reaching a station says when the next leaves: not again right after it.
    const there = notices(FOLLOWING, new Date(at("14:26")), { ahead: 10 })[0];
    expect(there?.kind).toBe("change");
    expect(notices({ ...FOLLOWING, told: there?.told }, new Date(at("14:27")), { ahead: 10 })).toEqual([]);
  });

  it("names the next one when it is another line", () => {
    const five = {
      leg: 0,
      asked: 0,
      found: [
        {
          ride: { ...TRAM, line: "5", tripId: "t5", from: { ...TRAM.from, time: at("14:22") } },
          arrives: at("14:58"),
        },
      ],
    };
    expect(titles(run({}, {}, [five]), "14:13")).toEqual([
      ["Tram 25 leaves in 5 min", "Kronenburg, 15:18, then Tram 5 at 15:22"],
    ]);
  });

  it("sleeps longer the further away the journey is, and plans for the next one only when near", () => {
    let [t, looks, plans] = [Date.parse(at("04:00")), 0, 0];
    while (t < Date.parse(at("13:43"))) {
      if (wantsNext(FOLLOWING, new Date(t))) plans++;
      t = lookAgain(FOLLOWING, new Date(t)) ?? Number.NaN;
      looks++;
    }
    expect(looks).toBeLessThan(45);
    expect(plans).toBe(0);
    expect(wantsNext(FOLLOWING, new Date(at("13:50")))).toBe(true);
  });

  it("says nothing of what the Person is past, and stops at the end", () => {
    const now = new Date(at("14:13"));
    expect(notices({ ...FOLLOWING, step: 4 }, now)).toEqual([]);
    expect(lookAgain({ ...FOLLOWING, step: 4 }, now)).toBeNull();
    expect(lookAgain(FOLLOWING, new Date(at("14:50")))).toBeNull();
    // Days ahead, first a day before.
    expect(new Date(lookAgain(FOLLOWING, new Date("2026-12-10T12:00:00Z")) ?? 0).toISOString()).toMatch(
      /^2026-12-21T/,
    );
    const again = (time: string) => new Date(lookAgain(FOLLOWING, new Date(at(time))) ?? 0).toISOString();
    expect(again("13:00")).toBe("2026-12-22T13:15:00.000Z");
    expect(again("13:50")).toBe("2026-12-22T13:55:00.000Z");
    expect(again("14:05")).toBe("2026-12-22T14:06:00.000Z");
  });
});

const SUB = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc123",
  p256dh: "BOr6ZBf0cX7l0vsAD3e4x4Pfx3xyD9t3cOw8Jxrq9ZbqWwXsyHZ0Bqv0VvE6t4UQpS2Jk1M0Y7Z2pM0q2l6y0A8", // gitleaks:allow (made up for the tests)
  auth: "k8JV6sjdbhAi1n3_LDBLvA", // gitleaks:allow (made up for the tests)
};
let n = 0;
const store = () => transportStoreFor(env as never, `notify${++n}@example.com`);
const press = (me: ReturnType<typeof store>, action: string, fields: Record<string, string>) =>
  act({ store: me, planner: new Transitous(fakeTransitous({}).fetcher), now: new Date() }, action, fields);
/** The board's journey, leaving in four minutes. */
function soon(): Following {
  const by = Math.floor(Date.now() / 60_000) * 60_000 + 4 * 60_000 - Date.parse(at("14:18"));
  return JSON.parse(
    JSON.stringify(FOLLOWING).replace(/2026-12-22T\d\d:\d\d:00Z/g, (t) =>
      new Date(Date.parse(t) + by).toISOString().replace(".000Z", "Z"),
    ),
  );
}

describe("a followed journey's notifications", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Everything the store asks the outside world: Transitous is away, a push service answers `status`. */
  const outside = (status = 201) => {
    const pushed: Request[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const r = new Request(input, init);
      if (!r.url.includes("fcm.googleapis.com")) return new Response(null, { status: 503 });
      pushed.push(r);
      return new Response(null, { status });
    });
    return pushed;
  };

  it("go to no address but a browser's own push service", async () => {
    const me = store();
    for (const endpoint of ["https://evil.example/x", "http://fcm.googleapis.com/x", ""])
      expect((await press(me, "push-subscribe", { ...SUB, endpoint })).notice?.kind).toBe("error");
    expect((await press(me, "push-subscribe", { ...SUB, auth: "<script>" })).notice?.kind).toBe("error");
    expect((await me.notifications()).on).toBe(false);
    expect(await press(me, "push-subscribe", SUB)).toEqual({ redirect: "/c/transport" });
    expect((await me.notifications()).on).toBe(true);
  });

  it("come only while a journey is followed and Notify me is on", async () => {
    const me = store();
    await me.follow(soon());
    expect(await me.nextLook()).toBeNull();
    await press(me, "push-subscribe", SUB);
    expect(await me.nextLook()).not.toBeNull();
    // Another phone's switch leaves this one on.
    await press(me, "follow-notify", { endpoint: `${SUB.endpoint}-other` });
    expect((await me.notifications()).on).toBe(true);
    await press(me, "follow-notify", { endpoint: SUB.endpoint });
    expect([await me.nextLook(), (await me.notifications()).on]).toEqual([null, false]);
    await press(me, "push-subscribe", SUB);
    await press(me, "follow-stop", { key: "k" });
    expect(await me.nextLook()).toBeNull();
  });

  it("wake the phone with an empty push, and say it to that Person alone, once", async () => {
    const pushed = outside();
    const [me, other] = [store(), store()];
    await me.follow(soon());
    await press(me, "push-subscribe", SUB);
    expect(await runDurableObjectAlarm(me as never)).toBe(true);
    expect(pushed.map((r) => [r.url, r.headers.get("Content-Length")])).toEqual([[SUB.endpoint, "0"]]);
    expect(await me.notice()).toMatchObject({ title: expect.stringMatching(/^Tram 25 leaves in \d min$/) });
    expect(await other.notice()).toBeNull();
    expect(await runDurableObjectAlarm(me as never)).toBe(true);
    expect(pushed).toHaveLength(1);
    expect(await me.nextLook()).toBeGreaterThan(Date.now());
  });

  it("come as long before as the Person chose, again when they chose a shorter time", async () => {
    outside();
    const me = store();
    await press(me, "tell-ahead", { ahead: "20" });
    expect(await me.ahead()).toBe(20);
    await me.follow(soon());
    await press(me, "push-subscribe", SUB);
    await runDurableObjectAlarm(me as never);
    const told = async () => JSON.parse((await me.memo("follow")) ?? "null").told;
    expect(await told()).toHaveProperty("soon-0");
    await press(me, "tell-ahead", { ahead: "2" });
    expect(await told()).not.toHaveProperty("soon-0");
    for (const ahead of ["7", "-5", "", "x"])
      expect((await press(me, "tell-ahead", { ahead })).notice?.kind).toBe("error");
    expect(await me.ahead()).toBe(2);
  });

  it("are tried again when the push service was away", async () => {
    outside(503);
    const me = store();
    await me.follow(soon());
    await press(me, "push-subscribe", SUB);
    await runDurableObjectAlarm(me as never);
    vi.unstubAllGlobals();
    const pushed = outside();
    await runDurableObjectAlarm(me as never);
    expect(pushed).toHaveLength(1);
  });

  it("forget a phone that is gone", async () => {
    outside(410);
    const me = store();
    await me.follow(soon());
    await press(me, "push-subscribe", SUB);
    await runDurableObjectAlarm(me as never);
    expect((await me.notifications()).on).toBe(false);
  });
});
