// What was deleted is kept 7 days and comes back as it was (packages/connector/src/store/bin.ts), tried on Transport's store.
import { env, runInDurableObject } from "cloudflare:test";
import { expect, it } from "vitest";
import { transportStoreFor } from "../../src/store";

const DAY = 86_400_000;
const place = (name: string) => ({ name, place: `nl-${name}` });
const age = (store: ReturnType<typeof transportStoreFor>, days: number) =>
  runInDurableObject(store, (_store, state) => {
    state.storage.sql.exec("UPDATE deleted SET at = ?", Date.now() - days * DAY);
  });

it("brings a stop and a destination back as they were, once", async () => {
  const store = transportStoreFor(env, "undo-a@example.com");
  await store.saveStop({ id: "s1", name: "Centraal", lat: 52.37, lon: 4.9, country: "NL" });
  await store.saveDestination({ name: "Work", to: place("B"), country: "NL" });
  const [stops, destinations] = [await store.stops(), await store.destinations()];
  await store.removeStop("s1");
  await store.removeDestination("work", "NL");
  expect([await store.stops(), await store.destinations()]).toEqual([[], []]);
  const deleted = await store.recentlyDeleted();
  expect(deleted.map((d) => `${d.what}: ${d.title}`)).toEqual(["Destination: Work", "Stop: Centraal"]);
  for (const { id } of deleted) expect(await store.bringBack(id)).toBeNull();
  expect([await store.stops(), await store.destinations()]).toEqual([stops, destinations]);
  expect(await store.recentlyDeleted()).toEqual([]);
  expect(await store.bringBack(deleted[0]?.id ?? "")).toMatch(/can't be restored/);
});

it("never replaces what took its name since, and says so", async () => {
  const store = transportStoreFor(env, "undo-b@example.com");
  await store.saveDestination({ name: "Work", to: place("B"), country: "NL" });
  await store.removeDestination("Work", "NL");
  await store.saveDestination({ name: "Work", to: place("C"), country: "NL" });
  const [old] = await store.recentlyDeleted();
  expect(await store.bringBack(old?.id ?? "")).toMatch(/with that name/);
  expect((await store.destinations()).map((d) => d.to.name)).toEqual(["C"]);
  expect(await store.recentlyDeleted()).toHaveLength(1);
});

it("is gone for good after 7 days, and with Remove at once", async () => {
  const store = transportStoreFor(env, "undo-c@example.com");
  const drop = async (id: string) => {
    await store.saveStop({ id, name: id, lat: 1, lon: 2 });
    await store.removeStop(id);
  };
  await drop("old");
  await age(store, 6.9);
  const [kept] = await store.recentlyDeleted();
  expect(kept?.title).toBe("old");
  await age(store, 7);
  expect(await store.recentlyDeleted()).toEqual([]);
  expect(await store.bringBack(kept?.id ?? "")).toMatch(/can't be restored/);
  await drop("new");
  await runInDurableObject(store, (_store, state) => {
    const rows = state.storage.sql.exec<{ body: string }>("SELECT body FROM deleted_row").toArray();
    expect(rows.map((r) => JSON.parse(r.body).id)).toEqual(["new"]);
  });
  await store.forget();
  expect(await store.recentlyDeleted()).toEqual([]);
});
