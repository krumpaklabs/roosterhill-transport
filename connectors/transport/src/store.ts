import { bin } from "@roosterhill/connector/bin";
import { personStore, speaksItself } from "@roosterhill/connector/store";
import type { End } from "./data";
import { FollowStore, type Memo } from "./follow/follow-store";
import { inCountry, MAX_STOPS, MOST_ROUTES } from "./load";
import { say } from "./words/words";
import { isSpot } from "./words/written";

export type { Memo } from "./follow/follow-store";

/** A stop the Person keeps on their page, under Your stops. */
export type SavedStop = {
  id: string;
  name: string;
  lat: number;
  lon: number;
  country?: string | undefined;
  show?: Shown | undefined;
};

/** What the Person wants to see of a stop: not these kinds, this one first, only what goes there. */
export type Shown = { off?: string[]; first?: string; to?: string[] };

/** A trip the Person makes often, such as Home to work: two places, by stop id or `lat,lon`. */
export type SavedRoute = {
  name: string;
  from: { name: string; place: string };
  to: { name: string; place: string };
  /** Its country (ISO code): the one chosen when it was kept. Routes kept before 22 Dec 2026 have none. */
  country?: string | undefined;
  /** When the Person usually leaves (08:00): until then the page says how it goes from that time. */
  leaves?: string | undefined;
};

/** The journeys an assistant may plan for one Person in a day. */
const PLANS_A_DAY = 100;

/**
 * One Person's Transport data, in their own Durable Object (ADR 0004): the stops and routes they keep and the
 * country they last chose. Where they are is kept only in a plan from Where I am, and goes by itself (follow-store.ts).
 */
export class TransportStore extends FollowStore {
  protected override tables(sql: SqlStorage) {
    super.tables(sql);
    sql.exec(
      "CREATE TABLE IF NOT EXISTS stop (id TEXT PRIMARY KEY, name TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, country TEXT, position INTEGER NOT NULL)",
    );
    sql.exec(
      "CREATE TABLE IF NOT EXISTS route (name TEXT PRIMARY KEY COLLATE NOCASE, body TEXT NOT NULL, position INTEGER NOT NULL)",
    );
    if (!sql.exec("SELECT 1 FROM pragma_table_info('stop') WHERE name = 'show'").toArray().length)
      sql.exec("ALTER TABLE stop ADD COLUMN show TEXT");
  }

  /** What a page is made of, in one question: the stops and routes, and what was last asked for and set. */
  kept() {
    this.forgetWhere();
    const memos = this.ctx.storage.sql
      .exec("SELECT substr(key, 6) AS key, value FROM setting WHERE key LIKE 'memo:%'")
      .toArray()
      .map((r) => [String(r.key), String(r.value)]);
    return {
      country: this.country(),
      recent: this.recentCountries(),
      stops: this.stops(),
      routes: this.routes(),
      memos: Object.fromEntries(memos) as Partial<Record<Memo, string>>,
    };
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

  stops(): SavedStop[] {
    return this.ctx.storage.sql
      .exec("SELECT id, name, lat, lon, country, show FROM stop ORDER BY position")
      .toArray()
      .map((r) => ({
        id: String(r.id),
        name: String(r.name),
        lat: Number(r.lat),
        lon: Number(r.lon),
        country: r.country === null ? undefined : String(r.country),
        ...(r.show === null ? {} : { show: JSON.parse(String(r.show)) as Shown }),
      }));
  }

  /** Adds a stop at the end. One kept already stays what the Person calls it; `full`: as many show in its country as fit. */
  saveStop(stop: SavedStop): "kept" | "already" | "full" {
    const all = this.stops();
    const already = all.some((s) => s.id === stop.id);
    const country = stop.country ?? this.country();
    if (!already && all.filter((s) => inCountry(s, country, this.recentCountries())).length >= MAX_STOPS)
      return "full";
    this.ctx.storage.sql.exec(
      `INSERT INTO stop (id, name, lat, lon, country, position)
       VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM stop))
       ON CONFLICT (id) DO UPDATE SET country = COALESCE(country, excluded.country)`,
      stop.id,
      stop.name,
      stop.lat,
      stop.lon,
      stop.country ?? null,
    );
    return already ? "already" : "kept";
  }

  /** What the Person calls a stop, and what they want to see of it. */
  changeStop(id: string, { name, show }: { name?: string; show?: Shown }) {
    const sql = this.ctx.storage.sql;
    if (name) sql.exec("UPDATE stop SET name = ? WHERE id = ?", name, id);
    if (show) sql.exec("UPDATE stop SET show = ? WHERE id = ?", JSON.stringify(show), id);
  }

  /** Puts two stops in each other's place. */
  swapStops(a: string, b: string) {
    this.ctx.storage.sql.exec(
      `UPDATE stop SET position = (SELECT SUM(position) FROM stop WHERE id IN (?1, ?2)) - position
       WHERE id IN (?1, ?2) AND (SELECT COUNT(*) FROM stop WHERE id IN (?1, ?2)) = 2`,
      a,
      b,
    );
  }

  /** True when a stop was removed. */
  removeStop(id: string): boolean {
    const title = this.stops().find((s) => s.id === id)?.name ?? "";
    return bin.put(this.ctx.storage.sql, { title, what: say("Stop"), icon: "map-pin" }, [
      ["stop", "id = ?", id],
    ]);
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

  /**
   * Adds a route at the end, or replaces the one with the same name in its country: Home to work may be in two. That one
   * is the answer, and its usual time stays when none is given. `full`: there are more than anyone takes often.
   */
  saveRoute(route: SavedRoute): SavedRoute | "full" | null {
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
    if (!replaces && this.routes().length >= MOST_ROUTES) return "full";
    const was = replaces?.route;
    this.ctx.storage.sql.exec(
      `INSERT INTO route (name, body, position) VALUES (?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM route))
       ON CONFLICT (name) DO UPDATE SET body = excluded.body`,
      replaces?.key ?? (country ? `${country}/${name}` : name),
      JSON.stringify({ ...(was?.leaves ? { leaves: was.leaves } : {}), ...route }),
    );
    return was ?? null;
  }

  /** The route by this name in the country chosen, else one from before routes had a country. */
  private routeIn(name: string, country: string | null) {
    const same = this.named(name);
    return same.find((r) => r.route.country === country) ?? same.find((r) => !country || !r.route.country);
  }

  /** Changes a route in its place, its name too; false when another one has that name already. */
  changeRoute(was: string, route: SavedRoute): boolean {
    const country = route.country ?? null;
    const found = this.routeIn(was, country);
    const other = this.routeIn(route.name, country);
    if (!found) this.saveRoute(route);
    else if (other && other.key !== found.key) return false;
    else
      this.ctx.storage.sql.exec(
        "UPDATE route SET name = ?, body = ? WHERE name = ?",
        route.country ? `${route.country}/${route.name}` : route.name,
        JSON.stringify(route),
        found.key,
      );
    return true;
  }

  /** Removes the route by this name in the country chosen; true when there was one. */
  removeRoute(name: string, country: string | null): boolean {
    const found = this.routeIn(name, country);
    if (!found) return false;
    const { name: title } = found.route;
    const gone = bin.put(this.ctx.storage.sql, { title, what: say("Route"), icon: "route" }, [
      ["route", "name = ?", found.key],
    ]);
    this.forgetAddresses(found.route);
    return gone;
  }

  /** The addresses of a route that went aren't offered as the last used ones any more, unless another route has them. */
  private forgetAddresses({ from, to }: SavedRoute) {
    const others = new Set(this.routes().flatMap((r) => [r.from.place, r.to.place]));
    const gone = [from.place, to.place].filter((place) => isSpot(place) && !others.has(place));
    const used = JSON.parse(this.memo("used") ?? "[]") as End[];
    if (gone.length) this.put("used", JSON.stringify(used.filter((u) => !gone.includes(u.place))));
  }

  /**
   * Counts the journeys an assistant plans; false when it has had its share of the day. Transitous, which everyone here asks
   * under one name, wants to hear of it before there are more than 720 a day.
   */
  mayPlan(count: number, now: number): boolean {
    return this.mayToday("plans", count, PLANS_A_DAY, now);
  }
}

speaksItself(TransportStore);

/** The Person's store, named from the email the Hub passes (ADR 0004). */
export function transportStoreFor(env: Env, email: string) {
  return personStore(env.TRANSPORT_STORE, email);
}
