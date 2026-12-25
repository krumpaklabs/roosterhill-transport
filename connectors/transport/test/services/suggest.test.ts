import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { suggestStops } from "../../src/load";
import { act } from "../../src/look/actions";
import { Transitous } from "../../src/services/transitous";
import { transportStoreFor } from "../../src/store";
import { fakeTransitous, GEOCODE } from "../fake";

let n = 0;
const store = () => transportStoreFor(env, `suggest${++n}@example.com`);
const watched = (answers: Record<string, unknown>) => {
  const fake = fakeTransitous(answers);
  return { planner: new Transitous(fake.fetcher), asked: fake.asked };
};

/** Trg Slavija as Transitous answers in Latin script, with the town under its kind of place. */
const SLAVIJA = [
  {
    type: "STOP",
    id: "rs-GSP_1",
    name: "Trg Slavija",
    lat: 44.8,
    lon: 20.47,
    country: "RS",
    modes: ["TRAM", "BUS", "TROLLEYBUS"],
    areas: [
      { name: "Grad Beograd", adminLevel: 6 },
      { name: "Gradska opština Vračar", adminLevel: 8, default: true },
    ],
  },
];

describe("stops suggested as the Person types", () => {
  it("lists their own stops first, then the country's, each with its town and what stops there", async () => {
    const me = store();
    await me.setCountry("NL");
    await me.saveStop({ id: "nl-kept", name: "Amsterdam, Overtoom Kept", lat: 1, lon: 2 });
    const { planner, asked } = watched({ "/api/v1/geocode": GEOCODE });
    expect(await suggestStops(me, planner, " Overtoom ")).toEqual([
      { value: "nl-kept", label: "Overtoom Kept", detail: "Your stop", at: { lat: 1, lon: 2 } },
      {
        value: "nl-OpenOV_stoparea:1",
        label: "Overtoom",
        detail: "Amsterdam · Tram, Bus",
        at: { lat: 52.36, lon: 4.87 },
      },
    ]);
    expect(new URL(asked[0]?.url ?? "").searchParams.get("text")).toBe("Overtoom");
  });

  it("asks nothing for one letter, and still lists their own stops when the planner is down", async () => {
    const me = store();
    await me.saveStop({ id: "nl-kept", name: "Overtoom", lat: 1, lon: 2 });
    const { planner, asked } = watched({});
    expect(await suggestStops(me, planner, "O")).toEqual([]);
    expect(asked).toHaveLength(0);
    expect(await suggestStops(me, planner, "over")).toEqual([
      { value: "nl-kept", label: "Overtoom", detail: "Your stop", at: { lat: 1, lon: 2 } },
    ]);
  });

  it("asks for Serbia's names in Latin script and names the town without its kind", async () => {
    const me = store();
    await me.setCountry("RS");
    const { planner, asked } = watched({ "/api/v1/geocode": SLAVIJA });
    expect(await suggestStops(me, planner, "Slavija")).toEqual([
      {
        value: "rs-GSP_1",
        label: "Trg Slavija",
        detail: "Vračar · Tram, Trolleybus, Bus",
        at: { lat: 44.8, lon: 20.47 },
      },
    ]);
    expect(new URL(asked[0]?.url ?? "").searchParams.get("language")).toBe("sr-Latn");
  });

  it("keeps a route between the stops picked in the list, and looks a typed name up", async () => {
    const me = store();
    const { planner, asked } = watched({ "/api/v1/geocode": GEOCODE });
    const save = (fields: Record<string, string>) =>
      act({ store: me, planner, now: new Date() }, "route-save", fields);
    await save({ name: "Work", from: "Overtoom", fromId: "nl-picked:9", to: "Dam", toId: "nl-picked:10" });
    expect(asked).toHaveLength(0);
    await save({ name: "Back", from: "Overtoom", fromId: "nl-picked:10", to: "Overtoom" });
    expect((await me.routes()).map((r) => [r.from.place, r.to.place])).toEqual([
      ["nl-picked:9", "nl-picked:10"],
      ["nl-picked:10", "nl-OpenOV_stoparea:1"],
    ]);
  });
});
