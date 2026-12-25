import { env } from "cloudflare:workers";
import type { DrawnPage } from "@roosterhill/connector";
import { describe, expect, it } from "vitest";
import { act, LOOKS } from "../src/look/actions";
import { transportPage } from "../src/look/page";
import type { Tools } from "../src/look/plan/plans";
import { suggestNear, suggestPlaces } from "../src/look/plan/suggest";
import { Transitous, TransitousError } from "../src/services/transitous";
import { transportStoreFor } from "../src/store";
import { fakeTransitous, PLAN } from "./fake";
import { HOME, NOW, type Scene, STOPS } from "./made-up";
import { page, person, tap } from "./people";

// What the pages do for a Person when they press something, with their real store.

let n = 0;
const me = (scene: Scene = {}) => person(scene, NOW, transportStoreFor(env, `look${++n}@example.com`));
const refused = async (of: Tools, action: string, fields: Record<string, string> = {}) =>
  (await act(of, action, fields))?.notice;
const memo = async (of: Tools, key: "draft" | "plan" | "travel" | "follow") =>
  JSON.parse((await of.store.memo(key)) ?? "null");
const id = (name: string) => STOPS[name]?.id ?? "";
const UTRECHT = { end: "to", place: "nl-OpenOV_stoparea:utrecht", name: "Utrecht Centraal", at: "" };
const FROM_HOME = { end: "from", place: HOME.place, name: HOME.name, at: HOME.place };
const windows = (p: DrawnPage) => (p.windows ?? []).map((w) => w.id);

describe("planning on the pages", () => {
  it("keeps From and To as they are picked, turns them round, and plans them on Go", async () => {
    const of = await me();
    await tap(of, "place", FROM_HOME);
    await tap(of, "place", UTRECHT);
    await tap(of, "swap");
    expect(await memo(of, "draft")).toMatchObject({
      from: { name: "Utrecht Centraal" },
      to: { name: "Home" },
    });
    await tap(of, "swap");
    expect(await tap(of, "go")).toEqual({ redirect: "/c/transport/ways" });
    const plan = await memo(of, "plan");
    expect(plan).toMatchObject({ from: "Home", to: "Utrecht Centraal", earlier: "EARLIER", later: "LATER" });
    expect(plan.journeys.length).toBeGreaterThan(3);
    expect(JSON.stringify(await page(of, "ways"))).toContain('"fastest":true');
    expect((await page(of, "way-0")).title).toBe("To Utrecht Centraal");
  });

  it("fills in where another Connector's page sends the Person, and plans nothing by itself", async () => {
    const of = await me();
    await tap(of, "place", FROM_HOME);
    const flight = { place: "52.31,4.76", name: "Amsterdam Schiphol", day: "2027-03-14", time: "05:00" };
    expect(await tap(of, "way-to", flight)).toEqual({ redirect: "/c/transport" });
    expect(await memo(of, "draft")).toMatchObject({
      from: { name: "Home" },
      to: { name: "Amsterdam Schiphol", at: { lat: 52.31, lon: 4.76 } },
      when: "arrive",
      day: "2027-03-14",
      time: "05:00",
    });
    expect(await memo(of, "plan")).toBeNull();
    for (const wrong of [{ place: "91,4" }, { place: "Schiphol" }, { time: "25:00" }, { day: "" }])
      expect((await refused(of, "way-to", { ...flight, ...wrong }))?.kind).toBe("error");
  });

  it("asks for what is missing in words, and takes no place that isn't one", async () => {
    const of = await me();
    expect(await refused(of, "go")).toEqual({ kind: "error", text: "Choose where to start." });
    await tap(of, "place", FROM_HOME);
    expect((await refused(of, "go"))?.text).toBe("Choose where to go.");
    await tap(of, "place", { ...FROM_HOME, end: "to" });
    expect((await refused(of, "go"))?.text).toBe("From and To are the same place.");
    for (const place of ["", "91,4", "52,181", "a b", "x".repeat(300)])
      expect((await refused(of, "place", { ...UTRECHT, place }))?.kind, place.slice(0, 9)).toBe("error");
    expect((await refused(of, "when", { when: "leave", time: "25:00" }))?.text).toBe("Choose a time.");
    expect((await refused(of, "page", { which: "later" }))?.text).toBe("Plan the journey again.");
    expect((await refused(of, "toString"))?.kind).toBe("error");
  });

  it("says when the first one goes when there is no way at that time", async () => {
    const of = await me({ noWay: true });
    await tap(of, "go", { route: "Work" });
    expect(JSON.stringify(await page(of, "ways"))).toContain("The first one is tomorrow at 05:42.");
  });

  it("answers in words when the planner is away", async () => {
    const of = await me({ down: true });
    expect((await refused(of, "go", { route: "Work" }))?.kind).toBe("error");
    expect(JSON.stringify(await page(of))).toContain("The journey planner doesn't answer");
  });

  it("goes by how the Person travels, in every plan from then on", async () => {
    const of = await me();
    const fake = fakeTransitous({ "/api/v5/plan": PLAN, "/api/v1/geocode": [] });
    const asking = { ...of, planner: new Transitous(fake.fetcher) };
    const asked = () =>
      new URL(fake.asked.filter((r) => r.url.includes("/plan")).at(-1)?.url ?? "").searchParams;
    await act(asking, "go", { route: "Work" });
    expect(asked().get("pedestrianProfile")).toBeNull();
    await tap(of, "travel", {
      "take-train": "on",
      "take-metro": "on",
      walk: "500",
      changes: "1",
      stepFree: "on",
    });
    expect(await memo(of, "travel")).toEqual({
      off: ["bus", "ferry"],
      walk: 60,
      changes: 1,
      extra: 0,
      stepFree: true,
    });
    await act(asking, "go", { route: "Work" });
    expect(asked().get("maxTransfers")).toBe("1");
    expect(asked().get("pedestrianProfile")).toBe("WHEELCHAIR");
    expect(asked().get("transitModes")).not.toContain("BUS");
    expect((await refused(of, "travel", {}))?.text).toBe("Leave at least one kind on.");
  });

  it("offers places as the Person types, and only near a real spot", async () => {
    const of = await me();
    const found = await suggestPlaces(of.store, of.planner, "duiv");
    expect(found[0]?.label ?? JSON.stringify(found[0])).toContain("Duivendrecht");
    expect(await suggestNear(of.planner, "nowhere")).toEqual([]);
  });
});

describe("what the Person keeps", () => {
  it("adds only stops the last search found, up to four", async () => {
    const of = await me();
    await tap(of, "stop-find", { q: "dam" });
    expect((await refused(of, "stops-add", { ids: "nl-somewhere-else" }))?.text).toBe(
      "Search for the stop again.",
    );
    await tap(of, "stops-add", { ids: id("Dam") });
    expect((await of.store.stops()).map((s) => s.name)).toEqual(["Duivendrecht", "Station Zuid", "Dam"]);
    const [strand, rai] = ["Strandvliet", "Amsterdam RAI"].map((name) => ({
      id: `nl-${name.replace(" ", "")}`,
      name,
      at: "52.3,4.9",
    }));
    await tap(of, "stop-add", strand);
    expect((await refused(of, "stop-add", rai))?.text).toBe(
      "Up to 4 stops show here. Remove one to add another.",
    );
  });

  it("shows of a stop what they want, in their order, and undoes a stop removed", async () => {
    const of = await me();
    const stop = id("Duivendrecht");
    await tap(of, "stop-up", { id: id("Station Zuid") });
    expect((await of.store.stops()).map((s) => s.name)).toEqual(["Station Zuid", "Duivendrecht"]);
    await tap(of, "stop-show", {
      id: stop,
      kinds: "Train\nMetro\nBus",
      "kind-Train": "on",
      "kind-Metro": "on",
      first: "Metro",
    });
    expect((await of.store.stops())[1]?.show).toEqual({ off: ["Bus"], first: "Metro" });
    expect((await refused(of, "stop-show", { id: stop, kinds: "Train\nMetro" }))?.text).toBe(
      "Leave at least one kind on.",
    );
    await tap(of, "stop-name", { id: stop, name: "My station" });
    const gone = await tap(of, "stop-remove", { id: stop });
    expect(gone.notice?.undo).toBeTruthy();
    await of.store.bringBack(gone.notice?.undo as string);
    expect((await of.store.stops())[1]).toMatchObject({
      name: "My station",
      show: { off: ["Bus"], first: "Metro" },
    });
    expect((await refused(of, "stop-name", { id: "nl-other", name: "x" }))?.text).toBe("That stop is gone.");
  });

  it("changes a route in its place, and never over another one", async () => {
    const of = await me();
    const work = (await of.store.routes())[0];
    const fields = {
      was: "Work",
      from: work?.from.name as string,
      fromId: work?.from.place as string,
      to: work?.to.name as string,
      toId: work?.to.place as string,
    };
    await tap(of, "route-save", { ...fields, name: "Office", leaves: "08:02" });
    expect((await of.store.routes()).map((r) => r.name)).toEqual(["Office", "Gym", "Parents"]);
    expect((await of.store.routes())[0]).toMatchObject({ leaves: "08:02", from: { name: "Home" } });
    expect((await refused(of, "route-save", { ...fields, was: "Office", name: "Gym" }))?.text).toBe(
      "You have a route Gym already.",
    );
    const gone = await tap(of, "route-remove", { name: "Gym" });
    expect((await of.store.routes()).map((r) => r.name)).toEqual(["Office", "Parents"]);
    expect(gone.notice?.undo).toBeTruthy();
  });

  it("changes the route of the country it is in, not its namesake in another", async () => {
    const of = await me();
    const [work] = await of.store.routes();
    if (!work) throw new Error("no route");
    await of.store.setCountry("RS");
    const slavija = { name: "Trg Slavija", place: "rs-GSP_1" };
    await of.store.saveRoute({
      name: "Work",
      from: slavija,
      to: { name: "Sajam", place: "rs-GSP_2" },
      country: "RS",
    });
    await tap(of, "route-save", {
      was: "Work",
      name: "Work",
      from: "Trg Slavija",
      fromId: "rs-GSP_1",
      to: "Zemun",
      toId: "rs-GSP_3",
    });
    const kept = (await of.store.routes()).filter((r) => r.name === "Work");
    expect(kept.map((r) => [r.country, r.to.name])).toEqual([
      ["NL", work.to.name],
      ["RS", "Zemun"],
    ]);
  });

  it("keeps one Person's things from another", async () => {
    const [mine, other] = [
      await me(),
      { ...(await me()), store: transportStoreFor(env, "empty@example.com") },
    ];
    await tap(mine, "go", { route: "Work" });
    expect(await memo(other, "plan")).toBeNull();
    expect((await refused(other, "go", { route: "Work" }))?.text).toBe("That route is gone.");
    expect(JSON.stringify(await page(other))).not.toContain("Duivendrecht");
  });
});

describe("when a journey is planned for", () => {
  const timed = async (of: Tools, day: string, time: string) => {
    await tap(of, "place", FROM_HOME);
    await tap(of, "place", UTRECHT);
    return tap(of, "when", { when: "leave", day, time });
  };

  it("takes a day that is gone, or an hour that is, for the next one", async () => {
    const of = await me();
    await timed(of, "2026-12-20", "08:00");
    expect(await memo(of, "plan")).toMatchObject({ when: "leave", time: "08:00", day: "2026-12-24" });
    await timed(of, "2026-12-24", "05:00");
    expect(await memo(of, "plan")).toMatchObject({ time: "05:00", day: "2026-12-25" });
    await timed(of, "2026-12-28", "05:00");
    expect(await memo(of, "plan")).toMatchObject({ day: "2026-12-28" });
  });

  it("knows the clock of an address by the stops near it", async () => {
    const fake = fakeTransitous({
      "/api/v6/stoptimes": { place: { name: "center" }, stopTimes: [{ place: { tz: "Europe/Belgrade" } }] },
    });
    expect(await new Transitous(fake.fetcher).timeZone("44.8,20.47")).toBe("Europe/Belgrade");
    const asked = new URL(fake.asked[0]?.url ?? "").searchParams;
    expect([asked.get("center"), asked.has("stopId")]).toEqual(["44.8,20.47", false]);
  });

  it("follows a route at its usual time when that is still to come, and opens the journey now", async () => {
    const of = await me();
    const work = (await of.store.routes())[0];
    if (!work) throw new Error("no route");
    await of.store.changeRoute("Work", { ...work, leaves: "08:40" });
    await tap(of, "route-follow", { route: "Work" });
    const usual = (await memo(of, "follow")).journey.start;
    expect(Date.parse(usual)).toBeGreaterThanOrEqual(Date.parse("2026-12-24T07:39:00Z"));
    const { redirect } = await tap(of, "route-open", { route: "Work", start: usual });
    const plan = await memo(of, "plan");
    expect(plan.journeys[Number(redirect?.split("-")[1])].start).toBe(usual);
    await tap(of, "route-open", { route: "Work" });
    expect(Date.parse((await memo(of, "plan")).journeys[0].start)).toBeLessThan(Date.parse(usual));
  });
});

describe("the new page", () => {
  it("keeps each stop with its own windows when the times of one can't be asked", async () => {
    const of = await me();
    const { planner } = of;
    const departures = planner.departures.bind(planner);
    planner.departures = async (stop, from) => {
      if (stop === id("Duivendrecht")) throw new TransitousError("away");
      return departures(stop, from);
    };
    const p = await page(of);
    const signs = [
      ...JSON.stringify(p.children).matchAll(/"id":"([^"]+)","name":"([^"]+)"[^[]*?"more":"#(stop-\d)"/g),
    ];
    expect(signs.map((m) => [m[2], m[3]])).toEqual([
      ["Duivendrecht", "stop-0"],
      ["Station Zuid", "stop-1"],
    ]);
    expect(p.windows?.find((w) => w.id === "stop-1")?.title).toBe("Station Zuid");
    expect(JSON.stringify(p.children)).toContain("No times right now.");
  });

  it("has every window its buttons open", async () => {
    const of = await me();
    await tap(of, "place", FROM_HOME);
    await tap(of, "place", UTRECHT);
    await tap(of, "go");
    for (const sub of [undefined, "ways", "way-0"]) {
      const p = await page(of, sub);
      const opened = [...JSON.stringify(p).matchAll(/"href":"#([\w-]+)"/g)].map((m) => m[1] as string);
      const missing = opened.filter(
        (o) => o !== "close" && !(o === "more" && p.more) && !windows(p).includes(o),
      );
      expect(missing, sub ?? "Transport").toEqual([]);
      // The frame's own windows are called so.
      for (const taken of ["all", "more"]) expect(windows(p)).not.toContain(taken);
      expect(new Set(windows(p)).size).toBe(windows(p).length);
    }
  });

  it("is the page itself for a way of a plan that is gone, and nothing for another address", async () => {
    const of = await me();
    for (const sub of ["way-0", "ways"]) expect((await transportPage(of, sub))?.title, sub).toBe("Transport");
    for (const sub of ["way--1", "way-x", "other"]) expect(await transportPage(of, sub), sub).toBeNull();
  });

  it("looks up no kept route by itself, and says what goes on along them when asked", async () => {
    const of = await me({
      changes: { "spr-08:12": { cancelled: true, notice: { headerText: "No Sprinters until 09:00" } } },
    });
    const { planner } = of;
    const plan = planner.plan.bind(planner);
    let plans = 0;
    planner.plan = async (...asked) => {
      plans++;
      return plan(...asked);
    };
    const before = await page(of);
    expect(plans).toBe(0);
    expect(JSON.stringify(before)).not.toContain("No Sprinters");
    expect(windows(before)).not.toContain("disruptions");
    expect((await tap(of, "disruptions")).redirect).toBe("/c/transport#disruptions");
    expect(plans).toBe(3);
    const after = await page(of);
    expect(plans).toBe(3);
    expect(JSON.stringify(after.children)).not.toContain("No Sprinters");
    expect(JSON.stringify(after.windows?.find((w) => w.id === "disruptions"))).toContain(
      "No Sprinters until 09:00",
    );
    planner.plan = async () => {
      throw new TransitousError("away");
    };
    expect((await refused(of, "disruptions"))?.text).toBe("The journey planner can't be reached right now.");
  });

  it("says a ride that is cancelled without a notice too, never All clear", async () => {
    const of = await me({ changes: { "spr-08:12": { cancelled: true } } });
    await tap(of, "disruptions");
    const shown = JSON.stringify((await page(of)).windows?.find((w) => w.id === "disruptions"));
    expect(shown).toContain("is cancelled");
    expect(shown).not.toContain("All clear");
  });

  it("lists as looks only what keeps nothing but what the page shows", async () => {
    const of = await me();
    const before = [await of.store.stops(), await of.store.routes(), await of.store.muted()];
    for (const look of LOOKS)
      await act(of, look, {
        ...UTRECHT,
        id: id("Dam"),
        q: "dam",
        trip: "spr-08:12",
        time: NOW.toISOString(),
      });
    expect([await of.store.stops(), await of.store.routes(), await of.store.muted()]).toEqual(before);
    expect(await memo(of, "follow")).toBeNull();
  });
});
