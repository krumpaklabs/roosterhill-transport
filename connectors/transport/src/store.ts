import { bin } from "@roosterhill/connector/bin";
import { personStore, speaksItself } from "@roosterhill/connector/store";
import type { End } from "./data";
import { FollowStore, type Memo } from "./follow/follow-store";
import type { Spot } from "./journeys/legs";
import { inCountry, MAX_STOPS, MOST_DESTINATIONS } from "./load";
import { destinationsOf } from "./old-routes";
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

/** Somewhere the Person goes often: their own name for it, and the place, by stop id or `lat,lon`. */
export type SavedDestination = {
  name: string;
  to: End;
  /** Its country (ISO code): the one chosen when it was kept. */
  country?: string | undefined;
};

/** Its key in the table: Home may be in two countries. */
const keyOf = ({ country, name }: SavedDestination) => (country ? `${country}/${name}` : name);

/** The journeys an assistant may plan for one Person in a day. */
const PLANS_A_DAY = 100;

/**
 * One Person's Transport data, in their own Durable Object (ADR 0004): the stops and destinations they keep and the
 * country they last chose. Where they are is kept only in a plan from Where I am, and goes by itself (follow-store.ts).
 */
export class TransportStore extends FollowStore {
  protected override tables(sql: SqlStorage) {
    super.tables(sql);
    sql.exec(
      "CREATE TABLE IF NOT EXISTS stop (id TEXT PRIMARY KEY, name TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, country TEXT, position INTEGER NOT NULL)",
    );
    sql.exec(
      "CREATE TABLE IF NOT EXISTS destination (name TEXT PRIMARY KEY COLLATE NOCASE, body TEXT NOT NULL, position INTEGER NOT NULL)",
    );
    sql.exec(
      "CREATE TABLE IF NOT EXISTS route (name TEXT PRIMARY KEY COLLATE NOCASE, body TEXT NOT NULL, position INTEGER NOT NULL)",
    );
    if (!sql.exec("SELECT 1 FROM pragma_table_info('stop') WHERE name = 'show'").toArray().length)
      sql.exec("ALTER TABLE stop ADD COLUMN show TEXT");
  }

  /** What a page is made of, in one question: the stops and destinations, and what was last asked for and set. */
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
      destinations: this.destinations(),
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

  destinations(): SavedDestination[] {
    this.fromRoutes();
    return this.keyed().map((d) => d.kept);
  }

  /** Each destination with its key in the table. */
  private keyed() {
    return this.ctx.storage.sql
      .exec("SELECT name AS key, body FROM destination ORDER BY position")
      .toArray()
      .map((r) => ({ key: String(r.key), kept: JSON.parse(String(r.body)) as SavedDestination }));
  }

  /** The routes of before become destinations. */
  private fromRoutes() {
    const sql = this.ctx.storage.sql;
    const old = sql.exec("SELECT body FROM route ORDER BY position").toArray();
    if (!old.length) return;
    const kept = this.keyed().map((d) => d.kept);
    const made = destinationsOf(
      old.map((r) => JSON.parse(String(r.body))),
      kept,
    );
    for (const d of made) this.keep(d);
    sql.exec("DELETE FROM route");
  }

  private keep(d: SavedDestination, key = keyOf(d)) {
    this.ctx.storage.sql.exec(
      `INSERT INTO destination (name, body, position) VALUES (?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM destination))
       ON CONFLICT (name) DO UPDATE SET body = excluded.body`,
      key,
      JSON.stringify(d),
    );
  }

  /** The destination by this name in the country, else one that has none, unless its stop id names another ("rs-Beograd_20199"). */
  private destinationIn(name: string, country: string | null) {
    this.fromRoutes();
    const same = this.keyed().filter((d) => d.kept.name.toLowerCase() === name.toLowerCase());
    const named = (d: SavedDestination) => /^([a-z]{2})-/.exec(d.to.place)?.[1]?.toUpperCase() ?? country;
    return (
      same.find((d) => (d.kept.country ?? null) === country) ??
      same.find((d) => !country || (!d.kept.country && named(d.kept) === country))
    );
  }

  /**
   * Adds a destination at the end, or replaces the one with the same name in its country: Home may be in two. That one is the
   * answer. `full`: there are more than anyone goes to often.
   */
  saveDestination(d: SavedDestination): SavedDestination | "full" | null {
    const was = this.destinationIn(d.name, d.country ?? null);
    if (!was && this.keyed().length >= MOST_DESTINATIONS) return "full";
    this.keep(d, was?.key);
    return was?.kept ?? null;
  }

  /** Changes a destination in its place, its name too; false when another one has that name already. */
  changeDestination(was: string, d: SavedDestination): boolean {
    const country = d.country ?? null;
    const [found, other] = [this.destinationIn(was, country), this.destinationIn(d.name, country)];
    if (!found) this.saveDestination(d);
    else if (other && other.key !== found.key) return false;
    else
      this.ctx.storage.sql.exec(
        "UPDATE destination SET name = ?, body = ? WHERE name = ?",
        keyOf(d),
        JSON.stringify(d),
        found.key,
      );
    return true;
  }

  /** Where a destination is, once a journey there has said it. */
  placeDestination(place: string, at: Spot) {
    for (const { key, kept } of this.keyed())
      if (kept.to.place === place && !kept.to.at) this.keep({ ...kept, to: { ...kept.to, at } }, key);
  }

  /** Removes the destination by this name in the country chosen; true when there was one. */
  removeDestination(name: string, country: string | null): boolean {
    const found = this.destinationIn(name, country);
    if (!found) return false;
    const { name: title, to } = found.kept;
    const gone = bin.put(this.ctx.storage.sql, { title, what: say("Destination"), icon: "map-pin" }, [
      ["destination", "name = ?", found.key],
    ]);
    this.forgetAddress(to.place);
    return gone;
  }

  /** The address of a destination that went isn't offered as a last used one any more. */
  private forgetAddress(place: string) {
    if (!isSpot(place) || this.keyed().some((d) => d.kept.to.place === place)) return;
    const used = JSON.parse(this.memo("used") ?? "[]") as End[];
    this.put("used", JSON.stringify(used.filter((u) => u.place !== place)));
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
