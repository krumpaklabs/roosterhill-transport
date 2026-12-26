import { DurableObject } from "cloudflare:workers";
import type { Deleted } from "../index";
import { STAYS } from "../push";
import { type Language, speaking } from "../words/language";
import { bin } from "./bin";

/** Where a store keeps the language of its Person. */
const LANGUAGE = "person_language";

/**
 * The base of every Connector's store for one Person (ADR 0004): a Durable Object with SQLite, named from the
 * Person's email. It brings what each store used to write for itself: its tables, made when it wakes, and numbered steps
 * that each run once, `forget()` that empties it at once, what was deleted in the last 7 days (bin.ts), and (with
 * `personStore`) the one way to find it.
 */
export abstract class PersonStore<E = unknown> extends DurableObject<E> {
  constructor(ctx: DurableObjectState, env: E) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => this.upgrade());
  }

  /**
   * The store's tables. Runs every time the store wakes, so it only creates what isn't there yet (CREATE TABLE IF
   * NOT EXISTS, a column added after checking for it).
   */
  protected abstract tables(sql: SqlStorage): void;

  /**
   * Changes that must happen exactly once per store (moving data, dropping a column), in order, after the tables.
   * A step is never edited or removed once it is live: a change is a new step at the end.
   */
  protected steps(): ((sql: SqlStorage) => void)[] {
    return [];
  }

  /** Makes the tables, then runs the steps this store hasn't had yet, each with its count in one transaction. */
  private upgrade() {
    const sql = this.ctx.storage.sql;
    bin.tables(sql);
    sql.exec(
      `CREATE TABLE IF NOT EXISTS ${LANGUAGE} (id INTEGER PRIMARY KEY CHECK (id = 1), language TEXT NOT NULL)`,
    );
    this.tables(sql);
    sql.exec(
      "CREATE TABLE IF NOT EXISTS schema_step (id INTEGER PRIMARY KEY CHECK (id = 1), done INTEGER NOT NULL)",
    );
    const done = sql.exec<{ done: number }>("SELECT done FROM schema_step").toArray()[0]?.done ?? 0;
    this.steps().forEach((step, i) => {
      if (i < done) return;
      this.ctx.storage.transactionSync(() => {
        step(sql);
        sql.exec(
          "INSERT INTO schema_step (id, done) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET done = excluded.done",
          i + 1,
        );
      });
    });
  }

  /**
   * The language the Person reads, kept here for what a store writes while nobody asks it anything: a notification, or
   * what it calls something in Recently deleted (`speaksItself`).
   */
  speak(language: Language) {
    this.ctx.storage.sql.exec(
      `INSERT INTO ${LANGUAGE} (id, language) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET language = excluded.language`,
      language,
    );
  }

  /** The language it was told last; English until then. */
  speaks(): Language {
    const [kept] = this.ctx.storage.sql
      .exec<{ language: Language }>(`SELECT language FROM ${LANGUAGE}`)
      .toArray();
    return kept?.language ?? "en";
  }

  /** Counts what is about to be done of `what`, up to `most` a day (in UTC); false, and nothing counted, when that is too much. */
  protected mayToday(what: string, much: number, most: number, now: number): boolean {
    const { sql } = this.ctx.storage;
    const day = Math.floor(now / 86_400_000);
    sql.exec(
      "CREATE TABLE IF NOT EXISTS today (what TEXT PRIMARY KEY, day INTEGER NOT NULL, n INTEGER NOT NULL)",
    );
    const [row] = sql.exec("SELECT n FROM today WHERE what = ? AND day = ?", what, day).toArray();
    const n = Number(row?.n ?? 0) + much;
    if (n > most) return false;
    sql.exec("INSERT OR REPLACE INTO today (what, day, n) VALUES (?, ?, ?)", what, day, n);
    return true;
  }

  /** What the Person deleted here in the last 7 days. */
  recentlyDeleted(): Deleted[] {
    return bin.list(this.ctx.storage.sql);
  }

  /** Puts one of those back as it was. Answers why not, or null. */
  bringBack(id: string): string | null {
    return bin.restore(this.ctx.storage, id);
  }

  /**
   * Deletes everything this Person has here, so they start again (Delete everything on Settings). Their phones, the key
   * those trust, the quiet hours and their language stay: how to reach them, not what they kept. Table by table and not with `deleteAll`,
   * as Cloudflare says of a store's changes, and not of that, that they can be turned back (docs/infra.md, Getting data back).
   */
  async empty() {
    const { storage } = this.ctx;
    await storage.deleteAlarm();
    storage.transactionSync(() => {
      dropAll(storage.sql, [...STAYS, LANGUAGE, ...this.stays]);
      this.upgrade();
    });
  }

  /** More tables of a store's own that `empty` leaves: what took setting up elsewhere, and is no data. */
  protected readonly stays: readonly string[] = [];

  /** Removes everything this Person has here, at once, an alarm too (Remove on the Admin page). */
  async forget() {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.upgrade();
  }

  /**
   * Puts this whole store back as it was at a moment in the last 30 days (docs/infra.md, Getting data back), for damage
   * nobody can undo themselves. No page or tool reaches it: only a step in a pull request, and the monthly practice. Answers
   * the bookmark that takes it back, then starts again as it was then. Cloudflare keeps no such history on a local site.
   */
  async goBack(to: number): Promise<string> {
    const { storage } = this.ctx;
    const undo = await storage.onNextSessionRestoreBookmark(await storage.getBookmarkForTime(to));
    // The answer goes out first: a store that stops takes its last answer with it.
    this.ctx.waitUntil(scheduler.wait(200).then(() => this.ctx.abort("Going back to an earlier moment")));
    return undo;
  }
}

/** Lets everything a store does, its alarm too, write in its Person's own language. Written once, under the class. */
export function speaksItself(store: { prototype: PersonStore }) {
  const names = new Set<string>();
  for (
    let of: object = store.prototype;
    of !== PersonStore.prototype;
    of = Object.getPrototypeOf(of) as object
  )
    for (const name of Object.getOwnPropertyNames(of)) names.add(name);
  const all = store.prototype as unknown as Record<string, unknown>;
  for (const name of names) {
    // A getter is read by what runs already.
    if (name === "constructor" || !isMethod(store.prototype, name)) continue;
    const run = all[name] as (...given: unknown[]) => unknown;
    Object.defineProperty(store.prototype, name, {
      configurable: true,
      writable: true,
      value(this: PersonStore, ...given: unknown[]) {
        return speaking(this.speaks(), () => run.apply(this, given));
      },
    });
  }
}

/** Whether a store has a method of that name, its own or of one it is made from. */
function isMethod(store: object, name: string): boolean {
  for (let of: object | null = store; of; of = Object.getPrototypeOf(of) as object | null) {
    const found = Object.getOwnPropertyDescriptor(of, name);
    if (found) return typeof found.value === "function";
  }
  return false;
}

/** Drops every table and view but those named; one that points at another was made after it, so it goes first. */
function dropAll(sql: SqlStorage, but: readonly string[]) {
  const all = sql
    .exec<{ type: string; name: string }>(
      `SELECT type, name FROM sqlite_master WHERE type IN ('table', 'view')
        AND substr(name, 1, 7) != 'sqlite_' AND substr(name, 1, 4) != '_cf_' ORDER BY type = 'view', rowid`,
    )
    .toArray();
  for (const { type, name } of all.toReversed()) if (!but.includes(name)) sql.exec(`DROP ${type} "${name}"`);
}

/**
 * The store of the Person the Hub named: always from that email, never from anything an Agent or a page sends.
 * The same Person whatever the case of the address.
 */
export function personStore<T extends Rpc.DurableObjectBranded | undefined>(
  stores: DurableObjectNamespace<T>,
  email: string,
): DurableObjectStub<T> {
  return stores.get(stores.idFromName(email.toLowerCase()));
}
