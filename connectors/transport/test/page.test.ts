import { env } from "cloudflare:workers";
import type { Block, PageWindow, Part, Row } from "@roosterhill/connector";
import { describe, expect, it } from "vitest";
import { act, clockToday, loadPage, nextOfEachLine } from "../src/actions";
import { lineColour } from "../src/lines";
import { shortName, transportPage } from "../src/page";
import { transportStoreFor } from "../src/store";
import { Transitous } from "../src/transitous";
import { fakeTransitous, GEOCODE, PLAN, STOPTIMES, TRIP } from "./fake";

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

const card = (blocks: Block[], title: string) =>
  blocks.find((b): b is Extract<Block, { kind: "card" }> => b.kind === "card" && b.title === title);
const rows = (parts: Part[] | undefined): Row[] =>
  (parts ?? []).flatMap((p) => (p.kind === "rows" ? p.rows : []));
const stations = (parts: Part[] | undefined) =>
  (parts ?? []).filter((p): p is Extract<Part, { kind: "station" }> => p.kind === "station");
const win = (windows: PageWindow[] | undefined, id: string) => windows?.find((w) => w.id === id);

describe("the Transport page", () => {
  it("starts empty, with the plan bar, the country button and the Transitous credit", async () => {
    const page = transportPage(await loadPage(store(), planner(), NOW));
    expect(page.controls?.[0]).toMatchObject({ label: "Choose a country", href: "#country" });
    expect(page.blocks[0]).toMatchObject({ kind: "bar", action: "plan" });
    const soon = card(page.blocks, "Your stops");
    expect(soon?.parts[0]).toMatchObject({
      kind: "rows",
      rows: [],
      empty: "Add a stop to see what leaves soon.",
    });
    expect(rows(card(page.blocks, "Disruptions")?.parts)).toEqual([
      { title: "None on your routes", end: { text: "All clear", tone: "good" } },
    ]);
    expect(page.credit).toEqual({ text: "Transitous", href: "https://transitous.org/sources/" });
  });

  it("adds a stop only from what the search found, then shows its next tram with the one after", async () => {
    const me = store();
    const p = planner(ALL);
    expect(await act(me, p, "add-stops", { ids: "nl-OpenOV_stoparea:1" })).toMatchObject({
      notice: { kind: "error" },
    });
    await act(me, p, "country", { country: "NL" });
    expect(await act(me, p, "find-stop", { q: "Overtoom" })).toEqual({ redirect: "/c/transport#add-stop" });
    const found = win(transportPage(await loadPage(me, p, NOW)).windows, "add-stop");
    // What was typed stays in the field, and the one stop found is ticked, with its town and what stops there.
    expect(found?.parts?.[0]).toMatchObject({
      kind: "form",
      action: "find-stop",
      fields: [{ value: "Overtoom" }],
    });
    expect(found?.form?.fields[0]).toMatchObject({
      kind: "checks",
      values: ["nl-OpenOV_stoparea:1"],
      options: [{ value: "nl-OpenOV_stoparea:1", label: "Overtoom", detail: "Amsterdam · Tram, Bus" }],
    });
    expect(await act(me, p, "add-stops", { ids: "nl-OpenOV_stoparea:1" })).toMatchObject({
      notice: { kind: "ok" },
    });

    const page = transportPage(await loadPage(me, p, NOW));
    // Each kept stop as its sign: the mode's icon, its name, the lines that call there, live or not.
    const [stop] = stations(card(page.blocks, "Your stops")?.parts);
    expect(stop).toMatchObject({
      name: "Overtoom",
      icon: "tram",
      live: true,
      lines: [{ label: "2", line: { color: "#004699", ink: "#ffffff" } }],
    });
    // Then its departures by direction: where they go and from which platform, minutes to go over the clock.
    expect(stop?.directions).toEqual([
      {
        title: "Towards Centraal Station",
        detail: "Platform B",
        departures: [
          {
            mark: { label: "2", line: { color: "#004699", ink: "#ffffff" } },
            to: "Centraal Station",
            when: "2",
            unit: "min",
            note: "08:18",
            late: "+3",
            href: "#dep-0",
          },
        ],
      },
    ]);
  });

  it("adds several stops at once, marks those already kept, and stays open to add more", async () => {
    const me = store();
    const many = [0, 1, 2, 3, 4].map((i) => ({ ...GEOCODE[0], id: `nl-${i}`, name: `Amsterdam, Stop ${i}` }));
    const p = planner({ ...ALL, "/api/v1/geocode": many });
    await act(me, p, "find-stop", { q: "Stop" });
    expect(await act(me, p, "add-stops", { ids: "nl-0\nnl-1\nnot-found" })).toEqual({
      notice: { kind: "ok", text: "2 stops added." },
      redirect: "/c/transport#add-stop",
    });
    const w = win(transportPage(await loadPage(me, p, NOW)).windows, "add-stop");
    const options = w?.form?.fields[0]?.options ?? [];
    expect(options.map((o) => o.done ?? "")).toEqual(["Added", "Added", "", "", ""]);
    expect(w?.form?.fields[0]?.values).toEqual([]);
    expect(w?.form?.submit).toBe("Add stops");
    expect(rows(w?.below).map((r) => r.title)).toEqual(["Stop 0", "Stop 1"]);
    // Four show on the page, so a fifth waits until one is removed.
    expect(await act(me, p, "add-stops", { ids: "nl-2\nnl-3\nnl-4" })).toMatchObject({
      notice: { kind: "error", text: "Up to 4 stops show here. Remove one to add another." },
    });
    expect(await act(me, p, "add-stops", {})).toMatchObject({
      notice: { kind: "error", text: "Tick a stop to add." },
    });
    expect(await act(me, p, "remove-stop", { id: "nl-0", back: "add-stop" })).toMatchObject({
      redirect: "/c/transport#add-stop",
    });
  });

  it("suggests stops in every stop field, and ticks the one picked from the suggestions", async () => {
    const me = store();
    const p = planner(ALL);
    let page = transportPage(await loadPage(me, p, NOW));
    const route = win(page.windows, "add-route");
    expect(route?.form?.fields.filter((f) => f.suggest === "stops").map((f) => f.name)).toEqual([
      "from",
      "to",
    ]);
    const search = win(page.windows, "add-stop")?.parts?.[0];
    expect(search).toMatchObject({ kind: "form", fields: [{ name: "q", suggest: "stops" }] });
    await act(me, p, "find-stop", { q: "Overtoom", qId: "rs-Beograd_1" });
    page = transportPage(await loadPage(me, p, NOW));
    const checks = win(page.windows, "add-stop")?.form?.fields[0];
    expect(checks?.options?.[0]?.value).toBe("rs-Beograd_1");
    expect(checks?.values).toEqual(["rs-Beograd_1"]);
  });

  it("shows each stop's departures under its own name, in the Person's order", async () => {
    const me = store();
    await me.saveStop({ id: "b", name: "Amsterdam, Leidseplein", lat: 1, lon: 2 });
    await me.saveStop({ id: "a", name: "Amsterdam, Overtoom", lat: 1, lon: 2 });
    const page = transportPage(await loadPage(me, planner(ALL), NOW));
    const signs = stations(card(page.blocks, "Your stops")?.parts);
    expect(signs.map((s) => s.name)).toEqual(["Leidseplein", "Overtoom"]);
    const [first, second] = signs.map((s) => s.directions.flatMap((d) => d.departures.map((x) => x.href)));
    expect(first?.length).toBeGreaterThan(0);
    expect(second?.[0]).toBe(`#dep-${first?.length}`);
  });

  it("splits a stop by platform, each side named by where it goes and the stop it calls at next", async () => {
    const me = store();
    await me.saveStop({ id: "a", name: "Amsterdam, Overtoom", lat: 1, lon: 2 });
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
          place: { ...later?.place, stopId: "q-west" },
        },
      ],
    };
    const page = transportPage(await loadPage(me, planner({ ...ALL, "/api/v6/stoptimes": twoSides }), NOW));
    const [stop] = stations(card(page.blocks, "Your stops")?.parts);
    expect(stop?.lines.map((l) => l.label)).toEqual(["1", "2"]);
    expect(stop?.directions.map((d) => [d.title, d.detail, d.back])).toEqual([
      ["Towards Centraal Station", "Next stop Dam", undefined],
      ["Towards Osdorp De Aker", undefined, true],
    ]);
  });

  it("shows a timetable's clock times over about how long, when the operator shares no live times", async () => {
    const me = store();
    await me.saveStop({ id: "a", name: "Amsterdam, Overtoom", lat: 1, lon: 2 });
    const timetable = { ...STOPTIMES, stopTimes: STOPTIMES.stopTimes.slice(1) };
    const page = transportPage(await loadPage(me, planner({ ...ALL, "/api/v6/stoptimes": timetable }), NOW));
    const [stop] = stations(card(page.blocks, "Your stops")?.parts);
    expect(stop?.live).toBe(false);
    expect(stop?.directions[0]?.departures[0]).toMatchObject({ when: "08:23", note: "about 7 min" });
    // A line with no colour of its own gets a steady one of its own, not the mode's.
    expect(stop?.lines[0]?.line).toEqual(lineColour("TRAM", undefined, undefined, "2"));
    expect(stop?.lines[0]?.line).not.toEqual(lineColour("TRAM"));
  });

  it("draws a departure's run as a timeline: where the tram is now, and the Person's stop", async () => {
    const me = store();
    const p = planner(ALL);
    await act(me, p, "find-stop", { q: "Overtoom" });
    await act(me, p, "add-stops", { ids: "nl-OpenOV_stoparea:1" });
    const dep = win(transportPage(await loadPage(me, p, NOW)).windows, "dep-0");
    const line = dep?.parts?.find((x) => x.kind === "timeline");
    expect(line).toMatchObject({ head: { label: "2", text: "2 min · then 7 min" } });
    const items = line?.kind === "timeline" ? line.items : [];
    // Two stops before the tram, to the one after the Person's: not the whole run.
    expect(items.map((i) => (i.kind === "stop" ? i.name : i.kind))).toEqual([
      "Nieuw Sloten",
      "Leidseplein",
      "Overtoom",
      "Dam",
    ]);
    expect(items[0]).toMatchObject({ time: "08:10", small: true, down: { color: "#004699" } });
    expect(items[0]).not.toHaveProperty("up");
    expect(items[1]).toMatchObject({ here: true, detail: "Tram is here now" });
    expect(items[2]).toMatchObject({ tag: { text: "Your stop" } });
    expect(items[2]).not.toHaveProperty("small");
    expect(items[3]).toMatchObject({ small: true });
    expect(items[3]).not.toHaveProperty("down");
  });

  it("plans a journey into the Journeys window, each option with its legs and a timeline", async () => {
    const me = store();
    const p = planner(ALL);
    expect(await act(me, p, "plan", { from: "Overtoom", to: "Utrecht Centraal", when: "0" }, NOW)).toEqual({
      redirect: "/c/transport#journeys",
    });
    const page = transportPage(await loadPage(me, p, NOW));
    expect(page.blocks[0]).toMatchObject({
      fields: [{ value: "Overtoom" }, { value: "Overtoom" }, { value: "0" }],
    });
    const [option] = rows(win(page.windows, "journeys")?.parts);
    expect(option).toMatchObject({ title: "08:16 → 09:02", detail: "46 min · 1 change", href: "#journey-0" });
    expect(option?.legs).toEqual([
      { minutes: 15, label: "2", line: { color: "#004699", ink: "#ffffff" } },
      { minutes: 8, walk: true },
      { minutes: 23, label: "IC", line: { color: "#ffc917", ink: "#003082" } },
    ]);
    const one = win(page.windows, "journey-0");
    expect(one?.title).toBe("08:16 to Utrecht Centraal");
    const tl = one?.parts?.find((x) => x.kind === "timeline");
    const items = tl?.kind === "timeline" ? tl.items : [];
    expect(items.map((i) => i.kind)).toEqual([
      "stop",
      "ride",
      "stop",
      "stop",
      "walk",
      "stop",
      "ride",
      "stop",
    ]);
    expect(items[3]).toMatchObject({ name: "Amsterdam Centraal", detail: "Get off · 2 stops" });
    expect(items[4]).toMatchObject({ text: "Change · 8 min to track 5" });
    expect(items[5]).toMatchObject({ detail: "Track 5", down: { color: "#ffc917" } });
  });

  it("keeps a route, shows it with its bar and any disruption on the way, and removes it", async () => {
    const me = store();
    const p = planner(ALL);
    expect(
      await act(me, p, "save-route", { name: "Home to work", from: "Overtoom", to: "Utrecht" }),
    ).toMatchObject({
      notice: { kind: "ok", text: "Home to work kept." },
    });
    const page = transportPage(await loadPage(me, p, NOW));
    expect(card(page.blocks, "Your routes")?.parts[0]).toMatchObject({
      kind: "journey",
      name: "Home to work",
      duration: "46 min",
      start: "08:16",
      href: "#route-0",
    });
    expect(rows(card(page.blocks, "Disruptions")?.parts)[0]).toMatchObject({
      title: "Amsterdam Centraal to Utrecht Centraal",
      detail: "Works between Utrecht and Den Bosch",
    });
    await act(me, p, "remove-route", { name: "home to work" });
    expect(rows(card(transportPage(await loadPage(me, p, NOW)).blocks, "Your routes")?.parts)).toEqual([]);
  });

  it("asks for a kept route's journeys by the minute, so a second look within it is the same address", async () => {
    const me = store();
    const { planner: p, asked } = watched(ALL);
    await act(me, p, "save-route", { name: "home to work", from: "Overtoom", to: "Utrecht Centraal" }, NOW);
    const plans = () => asked.filter((r) => r.url.includes("/api/v6/plan")).map((r) => r.url);
    const before = plans().length;
    await loadPage(me, p, new Date(NOW.getTime() + 1_234));
    await loadPage(me, p, new Date(NOW.getTime() + 41_987));
    const [first, second] = plans().slice(before);
    expect(first).toBeDefined();
    expect(second).toBe(first);
    expect(new URL(first ?? "").searchParams.get("time")).toMatch(/:00\.000Z$/);
  });

  it("plans to leave at or arrive by a time on the place's own clock", async () => {
    const me = store();
    const { planner: p, asked } = watched(ALL);
    await act(me, p, "plan", { from: "Overtoom", to: "Utrecht Centraal" }, NOW);
    await act(
      me,
      p,
      "plan",
      { from: "Overtoom", to: "Utrecht Centraal", when: "arrive", time: "09:30" },
      NOW,
    );
    const url = new URL(asked[asked.length - 1]?.url ?? "");
    expect(url.searchParams.get("time")).toBe("2026-12-21T08:30:00.000Z");
    expect(url.searchParams.get("arriveBy")).toBe("true");
    const page = transportPage(await loadPage(me, p, NOW));
    const options = win(page.windows, "journeys")?.parts?.[0];
    expect(options).toMatchObject({ kind: "controls" });
    expect(JSON.stringify(options)).toContain('"label":"Arrive by 09:30","on":true');
  });

  it("reads a clock time in summer and winter alike", () => {
    expect(clockToday("08:30", "Europe/Belgrade", new Date("2026-07-01T10:00:00Z")).toISOString()).toBe(
      "2026-07-01T06:30:00.000Z",
    );
    expect(clockToday("08:30", "Europe/Belgrade", new Date("2026-12-21T10:00:00Z")).toISOString()).toBe(
      "2026-12-21T07:30:00.000Z",
    );
  });

  it("remembers the country chosen, lists it under Recent, and refuses one it doesn't cover", async () => {
    const me = store();
    await act(me, planner(), "country", { country: "NL" });
    expect(await act(me, planner(), "country", { country: "RS" })).toEqual({ redirect: "/c/transport" });
    const page = transportPage(await loadPage(me, planner(), NOW));
    expect(page.controls?.[0]).toMatchObject({ label: "Serbia" });
    const pick = win(page.windows, "country")?.parts?.[0];
    expect(pick?.kind === "pick" ? pick.groups[0] : null).toEqual({
      label: "Recent",
      items: [
        { value: "RS", label: "Serbia", on: true },
        { value: "NL", label: "Netherlands" },
      ],
    });
    expect(await act(me, planner(), "country", { country: "XX" })).toMatchObject({
      notice: { kind: "error" },
    });
  });

  it("says so when the planner is down, instead of breaking the page", async () => {
    const me = store();
    await act(me, planner(ALL), "find-stop", { q: "Overtoom" });
    await act(me, planner(ALL), "add-stops", { ids: "nl-OpenOV_stoparea:1" });
    const page = transportPage(await loadPage(me, planner(), NOW));
    expect(card(page.blocks, "Your stops")?.parts[0]).toMatchObject({
      empty: "The journey planner can't be reached right now.",
    });
  });

  it("leaves out what has already gone, and shows each line to each place once with its next two", () => {
    const stop = { id: "a", name: "Overtoom", lat: 0, lon: 0 };
    const dep = (line: string, time: string) => ({
      line,
      mode: "TRAM",
      headsign: "Centraal",
      time,
      scheduled: time,
      live: false,
      cancelled: false,
    });
    const soon = nextOfEachLine(
      [
        {
          stop,
          departures: [
            dep("2", "2026-12-21T07:14:00Z"),
            dep("2", "2026-12-21T07:18:00Z"),
            dep("12", "2026-12-21T07:17:00Z"),
            dep("2", "2026-12-21T07:25:00Z"),
            dep("2", "2026-12-21T07:31:00Z"),
            dep("2", "2026-12-21T07:40:00Z"),
          ],
        },
      ],
      NOW,
    );
    expect(soon.map((s) => [s.first.line, s.first.time, s.next?.time, s.after?.time])).toEqual([
      ["12", "2026-12-21T07:17:00Z", undefined, undefined],
      ["2", "2026-12-21T07:18:00Z", "2026-12-21T07:25:00Z", "2026-12-21T07:31:00Z"],
    ]);
  });

  it("drops a town in front of a stop's name, but only the journey's own town", () => {
    expect(shortName("Amsterdam, Overtoom")).toBe("Overtoom");
    expect(shortName("Amsterdam, Leidseplein", "Amsterdam, Overtoom")).toBe("Leidseplein");
    expect(shortName("Amstelveen, Oranjebaan", "Amsterdam, Overtoom")).toBe("Amstelveen, Oranjebaan");
    expect(shortName("Trg Slavija")).toBe("Trg Slavija");
  });

  it("colours a line by its mode when the operator sends no colour", () => {
    expect(lineColour("TRAM")).toEqual({ color: "#2f6fd6", ink: "#ffffff" });
    expect(lineColour("REGIONAL_RAIL")).toEqual({ color: "#ffc917", ink: "#003082" });
    expect(lineColour("BUS", "#ffee00")).toEqual({ color: "#ffee00", ink: "#111111" });
  });

  it("gives lines 1 to 8 at a stop eight different colours", () => {
    const colours = ["1", "2", "3", "4", "5", "6", "7", "8"].map(
      (l) => lineColour("TRAM", undefined, undefined, l).color,
    );
    expect(new Set(colours).size).toBe(8);
    expect(lineColour("BUS", undefined, undefined, "N85")).toEqual(
      lineColour("BUS", undefined, undefined, "N85"),
    );
  });
});
