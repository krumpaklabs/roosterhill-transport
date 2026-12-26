import type { Notice, Quiet } from "@roosterhill/connector";
import { bin } from "@roosterhill/connector/bin";
import { Phones, type PushSubscription, pushTables } from "@roosterhill/connector/push";
import { PersonStore, personStore, speaksItself } from "@roosterhill/connector/store";
import type { Following, Notifying, Travel } from "./data";
import { liveJourney, over } from "./follow/follow";
import { type NextOnes, nextOnes } from "./follow/next-one";
import { type Due, KINDS, type Kind, lookAgain, notices, wantsNext } from "./follow/notices";
import { rideStep, sameRides, stepNow } from "./follow/rides";
import type { Journey } from "./journeys/legs";
import { newPlanner } from "./journeys/planner";
import { say } from "./words/words";

/** How long after a ride arrived it is still looked up. */
const JUST_OVER_MS = 5 * 60_000;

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

/**
 * What the store remembers of the page (`memo`): what was last asked for, and what the Person set: how they travel
 * (`travel`), the notifications they don't want (`quiet`), the places planned from and to lately (`used`), which countries have live times (`live`), and whether the country follows them (`auto`).
 */
export type Memo =
  | "found"
  | "plan"
  | "follow"
  | "notice"
  | "draft"
  | "board"
  | "checked"
  | "run"
  | "travel"
  | "quiet"
  | "used"
  | "live"
  | "auto";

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
    if (!sql.exec("SELECT 1 FROM pragma_table_info('stop') WHERE name = 'show'").toArray().length)
      sql.exec("ALTER TABLE stop ADD COLUMN show TEXT");
    pushTables(sql);
  }

  /** What a page is made of, in one question: the stops and routes, and what was last asked for and set. */
  kept() {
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

  /** Follows a journey, in the place of the one before. */
  async follow(following: Following) {
    this.setMemo("follow", JSON.stringify(following));
    await this.lookSoon();
  }

  /**
   * The step reached in the journey followed. Another journey by now, a step it doesn't have, or an older step than
   * one from another device changes nothing. In one go, so two quick taps can't pass each other.
   */
  async followStep(key: string, step: number, at: number) {
    const f = this.following();
    if (f?.key !== key || at < f.at || !Number.isInteger(step) || step < 0 || step > f.last) return;
    this.setMemo("follow", JSON.stringify({ ...f, step, at }));
    await this.lookSoon();
  }

  /** The times its vehicles had last, so a ride that is over keeps the ones it ran at, and the ways on after the next one. */
  followNow(key: string, ran: Journey, next: NextOnes[] = []) {
    const f = this.following();
    if (f?.key === key && sameRides(f.journey, ran))
      this.setMemo("follow", JSON.stringify({ ...f, ran, next }));
  }

  async stopFollowing(key: string) {
    if (this.following()?.key === key)
      this.ctx.storage.sql.exec("DELETE FROM setting WHERE key = 'memo:follow'");
    await this.lookSoon();
  }

  /** The kinds of notification the Person doesn't want, on any of their phones. */
  muted(): Kind[] {
    const off = JSON.parse(this.memo("quiet") ?? "[]") as string[];
    return KINDS.filter((k) => off.includes(k));
  }

  /** Turns one kind on or off, also for the journey followed now. */
  async tell(kind: Kind, on: boolean) {
    const rest = this.muted().filter((k) => k !== kind);
    this.setMemo("quiet", JSON.stringify(on ? rest : [...rest, kind]));
    await this.lookSoon();
  }

  setQuiet(hours: Quiet | null) {
    this.phones.setQuiet(hours);
  }

  private get phones() {
    return new Phones(this.ctx.storage.sql);
  }

  /** Whether a followed journey notifies any of the Person's phones, and the key a browser subscribes with. */
  async notifications(): Promise<Notifying> {
    return { on: this.phones.all().length > 0, key: await this.phones.publicKey() };
  }

  /** Keeps a phone's subscription, which turns notifications on. The caller has checked it (readPushSubscription). */
  async addPushSubscription(sub: PushSubscription) {
    this.phones.add(sub);
    await this.lookSoon();
  }

  /** Turns notifications off on the phone with this subscription, or on all of them. */
  async stopNotifying(endpoint?: string) {
    if (endpoint) this.phones.drop(endpoint);
    else this.phones.forget();
    await this.lookSoon();
  }

  /** What the last notification said, for the phone that was just woken by it. */
  notice(): Notice | null {
    const said = this.memo("notice");
    return said === null ? null : (JSON.parse(said) as Notice);
  }

  /** When it looks at the journey again, if it does (ms). */
  async nextLook(): Promise<number | null> {
    return this.ctx.storage.getAlarm();
  }

  /** Looks at the journey at once while one is followed and a phone wants to hear of it; else not again. */
  private async lookSoon() {
    if (this.following() && this.phones.all().length > 0) await this.ctx.storage.setAlarm(Date.now() + 1000);
    else await this.ctx.storage.deleteAlarm();
  }

  /**
   * While a journey is followed: its times now, and a push to the Person's phones when there is something to say
   * (notices.ts), one thing at a time. The push is empty: the phone asks what it says (`notice`).
   */
  override async alarm() {
    const f = this.following();
    const now = new Date();
    if (!f || over(f, now) || this.phones.all().length === 0) return;
    const planner = newPlanner();
    const j = f.ran ?? f.journey;
    // A ride just over is still looked up: it may have been held up in its last minutes.
    const step = rideStep(f);
    const at = (when: Date) => ({ ...f, lead: false, step: stepNow(j, step, when) });
    const [ran, next] = await Promise.all([
      liveJourney(planner, at(new Date(now.getTime() - JUST_OVER_MS))),
      wantsNext(f, now) ? nextOnes(planner, at(now), now, this.travel()) : f.next,
    ]);
    // Stopped, moved on or drawn by a page meanwhile: what is kept now counts.
    const kept = this.following();
    if (kept?.key !== f.key || !sameRides(kept.journey, ran)) return;
    const mine = { ...kept, ran, next };
    this.setMemo("follow", JSON.stringify(mine));
    const [due, more] = notices(mine, now, this.muted());
    // The phone asks for this one before the next takes its place.
    const again = more ? now.getTime() + 20_000 : lookAgain(mine, now);
    if (again !== null) await this.ctx.storage.setAlarm(again);
    if (due) await this.say(due, f.key);
  }

  /** Wakes the phones for one thing, remembered as said once a push service took it; else it is tried again soon. */
  private async say(due: Due, key: string) {
    this.setMemo("notice", JSON.stringify(due.notice));
    const taken = await this.phones.wake({ ttl: 300 });
    const f = this.following();
    if (f?.key !== key || this.phones.all().length === 0) return;
    if (taken === 0) await this.ctx.storage.setAlarm(Date.now() + 60_000);
    else this.setMemo("follow", JSON.stringify({ ...f, told: { ...f.told, ...due.told } }));
  }

  private travel() {
    const kept = this.memo("travel");
    return kept === null ? undefined : (JSON.parse(kept) as Travel);
  }

  private following() {
    const kept = this.memo("follow");
    return kept === null ? null : (JSON.parse(kept) as Following);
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
    return bin.put(this.ctx.storage.sql, { title, what: say("Route"), icon: "route" }, [
      ["route", "name = ?", found.key],
    ]);
  }
}

speaksItself(TransportStore);

/** The Person's store, named from the email the Hub passes (ADR 0004). */
export function transportStoreFor(env: Env, email: string) {
  return personStore(env.TRANSPORT_STORE, email);
}
