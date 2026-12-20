import { DurableObject } from "cloudflare:workers";

/** A stop the Person keeps on their page, for Leaving soon. */
export type SavedStop = { id: string; name: string; lat: number; lon: number; country?: string | undefined };

/** A trip the Person makes often, such as Home to work: two places, by stop id or `lat,lon`. */
export type SavedRoute = {
  name: string;
  from: { name: string; place: string };
  to: { name: string; place: string };
};

/**
 * One Person's Transport data, in their own Durable Object (ADR 0004): the stops and routes they keep and the
 * country they last chose. Nothing about where they are is kept.
 */
export class TransportStore extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => this.migrate());
  }

  private migrate() {
    const sql = this.ctx.storage.sql;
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
   * What the page last showed in a window, by name: the stops a search found, the journeys a plan found. Kept until the
   * next search replaces it, so the window shows it after the page reloads.
   */
  memo(key: "found" | "plan"): string | null {
    const row = this.ctx.storage.sql
      .exec("SELECT value FROM setting WHERE key = ?", `memo:${key}`)
      .toArray()[0];
    return row ? String(row.value) : null;
  }

  /** `value` is JSON, as `memo` gives it back. */
  setMemo(key: "found" | "plan", value: string) {
    this.ctx.storage.sql.exec(
      "INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      `memo:${key}`,
      value,
    );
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
       ON CONFLICT (id) DO UPDATE SET name = excluded.name`,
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

  /** Adds a route at the end, or replaces the one with the same name. */
  saveRoute(route: SavedRoute) {
    this.ctx.storage.sql.exec(
      `INSERT INTO route (name, body, position) VALUES (?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM route))
       ON CONFLICT (name) DO UPDATE SET body = excluded.body`,
      route.name,
      JSON.stringify(route),
    );
  }

  /** True when a route was removed. */
  removeRoute(name: string): boolean {
    return this.ctx.storage.sql.exec("DELETE FROM route WHERE name = ?", name).rowsWritten > 0;
  }

  /** Everything, at once and for good (Remove on the Admin page). */
  async forget() {
    await this.ctx.storage.deleteAll();
    this.migrate();
  }
}

/** The Person's store, named from the email the Hub passes (ADR 0004). */
export function transportStoreFor(env: Env, email: string) {
  return env.TRANSPORT_STORE.get(env.TRANSPORT_STORE.idFromName(email.toLowerCase()));
}
