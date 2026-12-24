import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { journeyTimeline } from "../../src/journeys/journeys";
import type { Journey } from "../../src/journeys/legs";
import { loadPage } from "../../src/load";
import { act } from "../../src/page/actions";
import { transportPage } from "../../src/page/page";
import { forgetStations, NsPrices } from "../../src/services/ns";
import { Transitous } from "../../src/services/transitous";
import { transportStoreFor } from "../../src/store";
import { fakeTransitous, PLAN } from "../fake";

const KEY = "test-ns-key";
const STATIONS = {
  payload: [
    {
      code: "ASD",
      namen: { lang: "Amsterdam Centraal", middel: "Amsterdam C.", kort: "Amsterdam" },
      synoniemen: [],
      lat: 52.3789,
      lng: 4.9004,
    },
    {
      code: "UT",
      namen: { lang: "Utrecht Centraal", middel: "Utrecht C.", kort: "Utrecht C" },
      synoniemen: ["Utrecht CS"],
      lat: 52.0889,
      lng: 5.1103,
    },
    {
      code: "ASA",
      namen: { lang: "Amsterdam Amstel", middel: "Amstel", kort: "Amstel" },
      synoniemen: [],
      lat: 52.3467,
      lng: 4.9178,
    },
  ],
};
/** Two trains at 08:39 and 08:54 Amsterdam time; the plan's train leaves at 08:42 (07:42 UTC). */
const TRIPS = {
  trips: [
    {
      legs: [{ origin: { plannedDateTime: "2026-12-21T08:54:00+0100" } }],
      productFare: { priceInCents: 990 },
    },
    {
      legs: [{ origin: { plannedDateTime: "2026-12-21T08:39:00+0100" } }],
      productFare: { priceInCents: 870 },
    },
  ],
};
const NS = {
  "/reisinformatie-api/api/v2/stations": STATIONS,
  "/reisinformatie-api/api/v3/trips": TRIPS,
};
const journeys = async () => new Transitous(fakeTransitous({ "/api/v6/plan": PLAN }).fetcher).plan("a", "b");

beforeEach(() => forgetStations());

describe("NS train prices", () => {
  it("sends the key in a header and never in the address, and asks by station code at the train's time", async () => {
    const ns = fakeTransitous(NS);
    const js = await journeys();
    await new NsPrices(KEY, ns.fetcher).price(js);
    for (const r of ns.asked) {
      expect(r.headers.get("Ocp-Apim-Subscription-Key")).toBe(KEY);
      expect(r.url).not.toContain(KEY);
    }
    const trips = new URL(ns.asked.find((r) => r.url.includes("/trips"))?.url ?? "");
    expect(Object.fromEntries(trips.searchParams)).toEqual({
      fromStation: "ASD",
      toStation: "UT",
      dateTime: "2026-12-21T07:42:00Z",
    });
  });

  it("puts the price of the train nearest the plan's on the train's leg, and none on the tram", async () => {
    const js = await journeys();
    await new NsPrices(KEY, fakeTransitous(NS).fetcher).price(js);
    expect(js[0]?.legs.map((l) => l.fare?.cents)).toEqual([undefined, undefined, 870]);
  });

  it("finds a station by where it is when its name differs, and asks NS nothing for a journey with no NS train", async () => {
    const station = NsPrices.find([{ code: "ASA", names: ["amsterdam amstel"], lat: 52.3467, lon: 4.9178 }], {
      name: "Amsterdam, Amstelstation",
      lat: 52.3466,
      lon: 4.9176,
    });
    expect(station?.code).toBe("ASA");
    const ns = fakeTransitous(NS);
    const tramOnly: Journey[] = [
      { ...((await journeys())[0] as Journey), legs: [(await journeys())[0]?.legs[0]] as Journey["legs"] },
    ];
    await new NsPrices(KEY, ns.fetcher).price(tramOnly);
    expect(ns.asked).toHaveLength(0);
  });

  it("leaves the price out when NS fails, without failing the plan", async () => {
    const js = await journeys();
    await new NsPrices(KEY, fakeTransitous(NS, 500).fetcher).price(js);
    expect(js[0]?.legs.some((l) => l.fare)).toBe(false);
  });

  it("shows the ticket where the train is boarded, and what the trains cost on the journey", async () => {
    const js = await journeys();
    await new NsPrices(KEY, fakeTransitous(NS).fetcher).price(js);
    const board = journeyTimeline(js[0] as Journey).find(
      (i) => i.kind === "stop" && i.name === "Amsterdam Centraal" && i.down !== "walk",
    );
    expect(board).toMatchObject({ detail: "Track 5 · 2nd class €8.70" });
    // A chat card's brief timeline says the price on the train ride, not on the stop.
    const brief = journeyTimeline(js[0] as Journey, true);
    expect(brief.find((i) => i.kind === "ride" && i.sub?.endsWith("2nd class €8.70"))).toBeDefined();
    expect(brief.some((i) => i.kind === "stop" && i.detail?.includes("€"))).toBe(false);

    const me = transportStoreFor(env, "ns@example.com");
    const planner = new Transitous(fakeTransitous({ "/api/v6/plan": PLAN }).fetcher);
    await act(
      me,
      planner,
      "plan",
      { from: "Overtoom", fromId: "a:1", to: "Utrecht", toId: "b:2", when: "0" },
      new Date(),
      new NsPrices(KEY, fakeTransitous(NS).fetcher),
    );
    const page = transportPage(await loadPage(me, planner, new Date("2026-12-21T07:16:00Z")));
    const options = page.windows?.find((w) => w.id === "journeys");
    const rows = (options?.parts ?? []).flatMap((p) => (p.kind === "rows" ? p.rows : []));
    expect(rows[0]).toMatchObject({ detail: "46 min · 1 change", value: "€8.70" });
  });
});
