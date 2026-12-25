import { env, runInDurableObject } from "cloudflare:test";
import { personStore } from "@roosterhill/connector/store";
import { describe, expect, it } from "vitest";

const stepOf = (state: DurableObjectState) =>
  state.storage.sql.exec<{ done: number }>("SELECT done FROM schema_step").toArray()[0]?.done;

describe("a Person's store (the shared base)", () => {
  it("is found from the email, whatever its case", () => {
    const a = personStore(env.TRANSPORT_STORE, "Base@Example.com");
    const b = personStore(env.TRANSPORT_STORE, "base@example.com");
    expect(a.id.equals(b.id)).toBe(true);
  });

  it("runs each numbered step once, in order, and remembers how far it got", async () => {
    const store = personStore(env.TRANSPORT_STORE, "steps@example.com");
    await store.saveStop({ id: "s1", name: "Centraal", lat: 52.37, lon: 4.9 });
    await runInDurableObject(store, (instance, state) => {
      const sql = state.storage.sql;
      expect(stepOf(state)).toBeUndefined();
      const base = instance as unknown as { steps(): ((sql: SqlStorage) => void)[]; upgrade(): void };
      // Neither step could run twice: the table would be there already, and the row would be doubled.
      base.steps = () => [
        (s) => s.exec("CREATE TABLE extra (x TEXT)"),
        (s) => s.exec("INSERT INTO extra VALUES ('once')"),
      ];
      base.upgrade();
      base.upgrade();
      expect(stepOf(state)).toBe(2);
      expect(sql.exec("SELECT x FROM extra").toArray()).toEqual([{ x: "once" }]);
      // A step added later runs alone.
      const two = base.steps();
      base.steps = () => [...two, (s) => s.exec("INSERT INTO extra VALUES ('later')")];
      base.upgrade();
      expect(stepOf(state)).toBe(3);
      expect(sql.exec("SELECT count(*) AS n FROM extra").one()).toEqual({ n: 2 });
    });
    // What the store kept is still there.
    expect((await store.stops()).map((s) => s.name)).toEqual(["Centraal"]);
  });

  it("leaves a step that failed uncounted, with nothing of it kept", async () => {
    const store = personStore(env.TRANSPORT_STORE, "failed@example.com");
    await store.stops();
    await runInDurableObject(store, (instance, state) => {
      const base = instance as unknown as { steps(): ((sql: SqlStorage) => void)[]; upgrade(): void };
      base.steps = () => [
        (s) => {
          s.exec("CREATE TABLE half (x TEXT)");
          throw new Error("stopped halfway");
        },
      ];
      expect(() => base.upgrade()).toThrow("stopped halfway");
      expect(stepOf(state)).toBeUndefined();
      expect(state.storage.sql.exec("SELECT name FROM sqlite_master WHERE name = 'half'").toArray()).toEqual(
        [],
      );
    });
  });

  it("forgets everything, an alarm too, and works after", async () => {
    const store = personStore(env.TRANSPORT_STORE, "gone@example.com");
    await store.saveStop({ id: "s1", name: "Centraal", lat: 52.37, lon: 4.9 });
    await runInDurableObject(store, (_i, state) => state.storage.setAlarm(Date.now() + 60_000));
    await store.forget();
    expect(await store.stops()).toEqual([]);
    await runInDurableObject(store, async (_i, state) => {
      expect(await state.storage.getAlarm()).toBeNull();
      expect(stepOf(state)).toBeUndefined();
    });
  });

  it("is emptied to start again: everything but the phones and the quiet hours, and nobody else's", async () => {
    const store = personStore(env.TRANSPORT_STORE, "empty@example.com");
    const other = personStore(env.TRANSPORT_STORE, "stays@example.com");
    const stop = { id: "s1", name: "Centraal", lat: 52.37, lon: 4.9 };
    await store.saveStop(stop);
    await other.saveStop(stop);
    const { key } = await store.notifications();
    await store.addPushSubscription({ endpoint: "https://fcm.googleapis.com/a", p256dh: "p", auth: "a" });
    await runInDurableObject(store, async (_i, state) => {
      const sql = state.storage.sql;
      sql.exec(
        "INSERT INTO deleted (at, who, title, what, icon) VALUES (?, '', 'Old', 'Stop', 'bus')",
        Date.now(),
      );
      // One table that points at another, and a view: neither may stand in the way.
      sql.exec("CREATE TABLE parent (id INTEGER PRIMARY KEY)");
      sql.exec("CREATE TABLE child (of INTEGER NOT NULL REFERENCES parent (id))");
      sql.exec("CREATE VIEW both AS SELECT id FROM parent JOIN child ON of = id");
      sql.exec("INSERT INTO parent VALUES (1)");
      sql.exec("INSERT INTO child VALUES (1)");
      await state.storage.setAlarm(Date.now() + 60_000);
    });
    await store.empty();
    expect(await store.stops()).toEqual([]);
    expect(await store.recentlyDeleted()).toEqual([]);
    expect(await store.notifications()).toEqual({ on: true, key });
    await runInDurableObject(store, async (_i, state) => {
      expect(await state.storage.getAlarm()).toBeNull();
      const left = state.storage.sql.exec(
        "SELECT 1 FROM sqlite_master WHERE name IN ('parent', 'child', 'both')",
      );
      expect(left.toArray()).toEqual([]);
    });
    await store.saveStop(stop);
    expect(await store.stops()).toHaveLength(1);
    expect(await other.stops()).toHaveLength(1);
  });
});
