import { PersonStore, personStore } from "@roosterhill/connector/store";
import type { Following } from "./data";
import type { Journey } from "./legs";
import type { NextOnes } from "./next-one";

/** A stop the Person keeps on their page, under Your stops. */
export type SavedStop = { id: string; name: string; lat: number; lon: number; country?: string | undefined };

/** A trip the Person makes often, such as Home to work: two places, by stop id or `lat,lon`. */
export type SavedRoute = {
  name: string;
  from: { name: string; place: string };
  to: { name: string; place: string };
  /** Its country (ISO code): the one chosen when it was kept. Routes kept before 22 Dec 2026 have none. */
  country?: string | undefined;
};

/** What the store remembers of the page (`memo`). */
type Memo = "found" | "plan" | "follow";

/**
 * One Person's Transport data, in their own Durable Object (ADR 0004): the stops and routes they keep and the
 * country they last chose. Nothing about where they are is kept.
 */
export class TransportStore extends PersonStore<Env> {
  protected tables(sql: SqlStorage) {
    sql.exec(
      "CREATE TABLE IF NOT EXISTS stop (id TEXT PRIMARY KEY, name TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, country TEXT, position INTEGER NOT NULL)",
    );
    sql.exec(
      "CREATE TABLE IF NOT EXISTS route (name TEXT PRIMARY KEY COLLATE NOCASE, body TEXT NOT NULL, position INTEGER NOT NULL)",
    );
    sql.exec("CREATE TABLE IF NOT EXISTS setting (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  }

  country(): string | null {
    const row = this.ctx.storage.sql.exec("SELECT value FROM setting WHERE key = 'country'").toArray()[0];
    return row ? String(row.value) : null;
  }

  /** Chooses the country, and puts it first among the recent ones (three at most). */
  setCountry(code: string) {
    const recent = [code, ...this.recentCountries().filter((c) => c !== code)].slice(0, 3);
    const sql = this.ctx.storage.sql;
    const put =
      "INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value";
    sql.exec(put, "country", code);
    sql.exec(put, "recent", JSON.stringify(recent));
  }

  /** The countries chosen lately, the current one first. */
  recentCountries(): string[] {
    const row = this.ctx.storage.sql.exec("SELECT value FROM setting WHERE key = 'recent'").toArray()[0];
    return row ? (JSON.parse(String(row.value)) as string[]) : [];
  }

  /**
   * What the page last showed, by name: the stops a search found, the journeys a plan found, the journey followed. Kept
   * until the next one replaces it, so the page shows it after it reloads.
   */
  memo(key: Memo): string | null {
    const row = this.ctx.storage.sql
      .exec("SELECT value FROM setting WHERE key = ?", `memo:${key}`)
      .toArray()[0];
    return row ? String(row.value) : null;
  }

  /** `value` is JSON, as `memo` gives it back. */
  setMemo(key: Memo, value: string) {
    this.ctx.storage.sql.exec(
      "INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      `memo:${key}`,
      value,
    );
  }

  /**
   * The step reached in the journey followed. Another journey by now, a step it doesn't have, or an older step than
   * one from another device changes nothing. In one go, so two quick taps can't pass each other.
   */
  followStep(key: string, step: number, at: number) {
    const f = this.following();
    if (f?.key !== key || at < f.at || !Number.isInteger(step) || step < 0 || step > f.last) return;
    this.setMemo("follow", JSON.stringify({ ...f, step, at }));
  }

  /** The times its vehicles had last, so a ride that is over keeps the ones it ran at, and the ways on after the next one. */
  followNow(key: string, ran: Journey, next: NextOnes[] = []) {
    const f = this.following();
    if (f?.key === key) this.setMemo("follow", JSON.stringify({ ...f, ran, next }));
  }

  stopFollowing(key: string) {
    if (this.following()?.key === key)
      this.ctx.storage.sql.exec("DELETE FROM setting WHERE key = 'memo:follow'");
  }

  private following() {
    const kept = this.memo("follow");
    return kept === null ? null : (JSON.parse(kept) as Following);
  }

  stops(): SavedStop[] {
    return this.ctx.storage.sql
      .exec("SELECT id, name, lat, lon, country FROM stop ORDER BY position")
      .toArray()
      .map((r) => ({
        id: String(r.id),
        name: String(r.name),
        lat: Number(r.lat),
        lon: Number(r.lon),
        country: r.country === null ? undefined : String(r.country),
      }));
  }

  /** Adds a stop at the end, or renames one already kept. */
  saveStop(stop: SavedStop) {
    this.ctx.storage.sql.exec(
      `INSERT INTO stop (id, name, lat, lon, country, position)
       VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM stop))
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, country = COALESCE(excluded.country, country)`,
      stop.id,
      stop.name,
      stop.lat,
      stop.lon,
      stop.country ?? null,
    );
  }

  /** True when a stop was removed. */
  removeStop(id: string): boolean {
    return this.ctx.storage.sql.exec("DELETE FROM stop WHERE id = ?", id).rowsWritten > 0;
  }

  routes(): SavedRoute[] {
    return this.ctx.storage.sql
      .exec("SELECT body FROM route ORDER BY position")
      .toArray()
      .map((r) => JSON.parse(String(r.body)) as SavedRoute);
  }

  /** The routes by this name, in any country, each with its key in the table. */
  private named(name: string) {
    return this.ctx.storage.sql
      .exec("SELECT name AS key, body FROM route")
      .toArray()
      .map((r) => ({ key: String(r.key), route: JSON.parse(String(r.body)) as SavedRoute }))
      .filter((r) => r.route.name.toLowerCase() === name.toLowerCase());
  }

  /** Adds a route at the end, or replaces the one with the same name in its country: Home to work may be in two. */
  saveRoute(route: SavedRoute) {
    const { country, name } = route;
    const same = this.named(name);
    // One kept before routes had a country, unless its stop id names another one ("rs-Beograd_20199").
    const old = same.find(
      (r) =>
        !r.route.country &&
        (!country ||
          !/^[a-z]{2}-/.test(r.route.from.place) ||
          r.route.from.place.startsWith(`${country.toLowerCase()}-`)),
    );
    const replaces = same.find((r) => r.route.country === country) ?? old;
    this.ctx.storage.sql.exec(
      `INSERT INTO route (name, body, position) VALUES (?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM route))
       ON CONFLICT (name) DO UPDATE SET body = excluded.body`,
      replaces?.key ?? (country ? `${country}/${name}` : name),
      JSON.stringify(route),
    );
  }

  /** Removes the route by this name in the country chosen; true when there was one. */
  removeRoute(name: string, country: string | null): boolean {
    const same = this.named(name);
    const key = (
      same.find((r) => r.route.country === country) ?? same.find((r) => !country || !r.route.country)
    )?.key;
    return (
      key !== undefined && this.ctx.storage.sql.exec("DELETE FROM route WHERE name = ?", key).rowsWritten > 0
    );
  }
}

/** The Person's store, named from the email the Hub passes (ADR 0004). */
export function transportStoreFor(env: Env, email: string) {
  return personStore(env.TRANSPORT_STORE, email);
}
