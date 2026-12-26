import { env, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { End } from "../../src/data";
import { act } from "../../src/look/actions";
import type { Tools } from "../../src/look/plan/plans";
import { transportStoreFor } from "../../src/store";
import { HOME, NOW } from "../made-up";
import { AT_HOME, FROM_DUIVENDRECHT, page, person, tap } from "../people";

// Where a Person goes often: from wherever they are, and what of it their store keeps.

let n = 0;
const me = () => person({}, NOW, transportStoreFor(env, `goes${++n}@example.com`));
const refused = async (of: Tools, action: string, fields: Record<string, string> = {}) =>
  (await act(of, action, fields))?.notice?.text;
const memo = async (of: Tools, key: "draft" | "plan" | "follow") =>
  JSON.parse((await of.store.memo(key)) ?? "null");
const names = async ({ store }: Tools) => (await store.destinations()).map((d) => d.name);
const later = (of: Tools, minutes: number) => ({ ...of, now: new Date(NOW.getTime() + minutes * 60_000) });
const UTRECHT = "nl-OpenOV_stoparea:utrecht";
const STREET = "52.36,4.87";

/** Rows as the store kept them until 26 December 2026. */
const oldRoutes = (of: Tools, routes: { name: string; from: End; to: End; country?: string }[]) =>
  runInDurableObject(of.store as ReturnType<typeof transportStoreFor>, (_, state) => {
    state.storage.sql.exec("DELETE FROM destination");
    routes.forEach((r, i) => {
      state.storage.sql.exec(
        "INSERT INTO route (name, body, position) VALUES (?, ?, ?)",
        r.name,
        JSON.stringify(r),
        i,
      );
    });
  });

describe("a tap on a destination", () => {
  it("plans from where the Person is, by its name when that is a destination too", async () => {
    const of = await me();
    expect(await tap(of, "go", { destination: "Work", ...AT_HOME })).toEqual({
      redirect: "/c/transport/ways",
    });
    expect(await memo(of, "plan")).toMatchObject({
      from: "Home",
      fromPlace: HOME.place,
      to: "Utrecht Centraal",
    });
    await tap(of, "go", { destination: "Work", here: STREET });
    expect(await memo(of, "plan")).toMatchObject({ from: "Where I am", fromPlace: STREET });
  });

  it("tells nobody later that they were at home: such a plan goes by itself too", async () => {
    const of = await me();
    const goes = () =>
      runInDurableObject(of.store as ReturnType<typeof transportStoreFor>, (_, state) =>
        state.storage.sql.exec("SELECT value FROM setting WHERE key = 'here'").toArray(),
      );
    await tap(of, "go", { destination: "Work", ...AT_HOME });
    expect(await goes()).toHaveLength(1);
    expect(await of.store.memo("used")).not.toContain(HOME.place);
  });

  it("asks where from when the browser may not say, and keeps where to", async () => {
    const of = await me();
    for (const here of ["", "91,4", "nonsense"])
      expect(await tap(of, "go", { destination: "Gym", here })).toEqual({ redirect: "/c/transport#from" });
    expect(await memo(of, "draft")).toMatchObject({ to: { name: "Station Zuid" } });
    expect(await memo(of, "plan")).toBeNull();
    await tap(of, "place", FROM_DUIVENDRECHT);
    expect(await tap(of, "go")).toEqual({ redirect: "/c/transport/ways" });
    expect(await refused(of, "go", { destination: "Nowhere" })).toBe("That destination is gone.");
  });

  it("goes from another From when one was picked, for an hour, and from where they are again after that", async () => {
    const of = await me();
    await tap(of, "place", FROM_DUIVENDRECHT);
    await tap(of, "go", { destination: "Work", here: STREET });
    expect((await memo(of, "plan")).from).toBe("Duivendrecht");
    await tap(later(of, 61), "go", { destination: "Work", here: STREET });
    expect((await memo(of, "plan")).from).toBe("Where I am");
    // Where they were a moment ago is not where they are now.
    await tap(later(of, 62), "go", { destination: "Gym", ...AT_HOME });
    expect((await memo(of, "plan")).from).toBe("Home");
  });

  it("follows the way to take at once", async () => {
    const of = await me();
    expect(await tap(of, "destination-follow", { destination: "Work", ...AT_HOME })).toEqual({
      redirect: "/c/transport",
    });
    expect(await memo(of, "follow")).toMatchObject({ start: "Home", step: 0 });
  });
});

describe("the page", () => {
  it("says where each destination is, for the browser to leave out the one they are at", async () => {
    const shown = JSON.stringify((await page(await me())).children);
    expect(shown).toContain(`"name":"Home","note":"Kerkstraat 12","at":{"lat":52.329,"lon":4.929}`);
    expect(shown).toContain('"here":true');
  });

  it("asks for the time in its own window, and plans once it has where from too", async () => {
    const of = await me();
    const at = { main: "1", when: "leave", day: "2026-12-24", time: "09:00" };
    expect(await tap(of, "when", at)).toEqual({ redirect: "/c/transport" });
    await tap(of, "place", { end: "to", place: "nl-x", name: "Work", at: "" });
    expect(await tap(of, "when", { ...at, ...AT_HOME })).toEqual({ redirect: "/c/transport/ways" });
    expect(await memo(of, "plan")).toMatchObject({ from: "Home", when: "leave", time: "09:00" });
  });
});

describe("the destinations kept", () => {
  const office = { was: "Work", place: "Utrecht Centraal", placeId: UTRECHT };

  it("change in their place, and never over another one", async () => {
    const of = await me();
    await tap(of, "destination-save", { ...office, name: "Office" });
    expect(await names(of)).toEqual(["Home", "Office", "Gym", "Parents"]);
    // Where it is stays known.
    expect((await of.store.destinations())[1]?.to.at).toBeTruthy();
    expect(await refused(of, "destination-save", { ...office, was: "Office", name: "Gym" })).toBe(
      "You have a destination Gym already.",
    );
    const gone = await tap(of, "destination-remove", { name: "Gym" });
    expect(await names(of)).toEqual(["Home", "Office", "Parents"]);
    expect(gone.notice?.undo).toBeTruthy();
    await of.store.bringBack(gone.notice?.undo as string);
    expect(await names(of)).toEqual(["Home", "Office", "Gym", "Parents"]);
  });

  it("are those of the country it is in, not their namesakes in another", async () => {
    const of = await me();
    await of.store.setCountry("RS");
    await of.store.saveDestination({ name: "Work", to: { name: "Sajam", place: "rs-GSP_2" }, country: "RS" });
    await tap(of, "destination-save", { was: "Work", name: "Work", place: "Zemun", placeId: "rs-GSP_3" });
    const kept = (await of.store.destinations()).filter((d) => d.name === "Work");
    expect(kept.map((d) => [d.country, d.to.name])).toEqual([
      ["NL", "Utrecht Centraal"],
      ["RS", "Zemun"],
    ]);
  });

  it("learn where they are from the first journey there", async () => {
    const of = await me();
    const place = UTRECHT;
    await of.store.saveDestination({ name: "Work", to: { name: "Utrecht Centraal", place }, country: "NL" });
    expect((await of.store.destinations())[1]?.to.at).toBeUndefined();
    await tap(of, "go", { destination: "Work", ...AT_HOME });
    expect((await of.store.destinations())[1]?.to.at).toMatchObject({ lat: expect.any(Number) });
  });
});

describe("the routes of before", () => {
  const [home, work] = [
    { name: "Home", place: "52.3,4.8" },
    { name: "Utrecht Centraal", place: "nl-work" },
  ];

  it("become where they went and began, each place once", async () => {
    const of = await me();
    await oldRoutes(of, [
      { name: "Home to work", from: home, to: work, country: "NL" },
      { name: "Back", from: work, to: home, country: "NL" },
      { name: "Gym", from: home, to: { name: "Zuid", place: "nl-gym" }, country: "NL" },
      {
        name: "Away",
        from: { name: "Where I am", place: STREET },
        to: { name: "Dam", place: "nl-dam" },
        country: "NL",
      },
    ]);
    const kept = await of.store.destinations();
    expect(kept.map((d) => [d.name, d.to.place])).toEqual([
      ["Work", "nl-work"],
      ["Home", "52.3,4.8"],
      ["Gym", "nl-gym"],
      ["Away", "nl-dam"],
    ]);
    expect(await of.store.destinations()).toEqual(kept);
  });

  it("keep a namesake apart, and one brought back later comes as one too", async () => {
    const of = await me();
    await oldRoutes(of, [{ name: "Home to work", from: home, to: work, country: "NL" }]);
    expect(await names(of)).toEqual(["Home", "Work"]);
    await runInDurableObject(of.store as ReturnType<typeof transportStoreFor>, (_, state) => {
      const back = { name: "Work", from: home, to: { name: "Den Haag", place: "nl-other" }, country: "NL" };
      state.storage.sql.exec(
        "INSERT INTO route (name, body, position) VALUES ('x', ?, 1)",
        JSON.stringify(back),
      );
    });
    expect(await names(of)).toEqual(["Home", "Work", "Work 2"]);
  });
});
