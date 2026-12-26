// What a Person deleted, kept for 7 days in the same store, so they can bring it back from Settings. The rows move as
// they are, so what comes back is exactly what went.

import type { Deleted } from "../index";
import { say } from "../words/shared";

export const UNDO_MS = 7 * 86_400_000;

/** A row as it waits, by its columns. */
export type Row = Record<string, string | number | null>;
/** What Settings shows of a deleted thing: its name, what it was (Recipe) and an icon of the design's set. */
type Shown = { title: string; what: string; icon: string };
/** Rows to move: a table, a condition and its values. */
type Rows = [table: string, where: string, ...values: (string | number)[]];
type Options = {
  /** Whose it was, in a store several People share. */
  who?: string;
  /** What it is a part of (a note's trip): it comes back only while that is there. */
  part?: { table: string; id: number };
  now?: number;
};

/** A deleted thing with its rows, to go on waiting in another store. */
export type Binned = Shown & {
  at: number;
  rows: { table: string; row: Row }[];
};

const taken = () =>
  say("Something with that name is there now. Rename or delete it first, then restore this.");
const partGone = () => say("What this belongs to was deleted too. Restore that first.");
const gone = () => say("That can't be restored any more.");

/** What an Agent is told after a delete, to pass on. */
export const CAN_COME_BACK = "The Person can bring it back for 7 days, in Settings under Recently deleted.";

export const bin = {
  /** Runs each time a store wakes: its tables, and nothing older than 7 days. */
  tables(sql: SqlStorage, now = Date.now()) {
    sql.exec(
      `CREATE TABLE IF NOT EXISTS deleted (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL,
        who TEXT NOT NULL, title TEXT NOT NULL, what TEXT NOT NULL, icon TEXT NOT NULL, part TEXT)`,
    );
    sql.exec(
      `CREATE TABLE IF NOT EXISTS deleted_row (deleted INTEGER NOT NULL REFERENCES deleted (id) ON DELETE CASCADE,
        tbl TEXT NOT NULL, body TEXT NOT NULL, blob_column TEXT, blob BLOB)`,
    );
    sql.exec("CREATE INDEX IF NOT EXISTS deleted_row_of ON deleted_row (deleted)");
    clear(sql, now);
  },

  /**
   * Deletes rows and keeps them for 7 days. The first is the thing itself, the others what hangs under it, so they go
   * in the other order. False when the thing isn't there. A row may hold one blob.
   */
  put(sql: SqlStorage, shown: Shown, rows: [Rows, ...Rows[]], options: Options = {}): boolean {
    const now = options.now ?? Date.now();
    clear(sql, now);
    const found = rows.map(([table, where, ...values]) => ({
      table,
      rows: sql.exec(`SELECT * FROM ${table} WHERE ${where}`, ...values).toArray(),
    }));
    if (!found[0]?.rows.length) return false;
    const { id } = sql
      .exec<{ id: number }>(
        "INSERT INTO deleted (at, who, title, what, icon, part) VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
        now,
        options.who ?? "",
        shown.title,
        shown.what,
        shown.icon,
        options.part ? JSON.stringify(options.part) : null,
      )
      .one();
    for (const { table, rows: kept } of found)
      for (const row of kept) {
        const blob = Object.entries(row).find(([, value]) => value instanceof ArrayBuffer);
        const rest = Object.fromEntries(Object.entries(row).filter(([name]) => name !== blob?.[0]));
        sql.exec(
          "INSERT INTO deleted_row (deleted, tbl, body, blob_column, blob) VALUES (?, ?, ?, ?, ?)",
          id,
          table,
          JSON.stringify(rest),
          blob?.[0] ?? null,
          blob?.[1] ?? null,
        );
      }
    for (const [table, where, ...values] of rows.toReversed())
      sql.exec(`DELETE FROM ${table} WHERE ${where}`, ...values);
    return true;
  },

  /** What can still come back, the last one deleted first. */
  list(sql: SqlStorage, who = "", now = Date.now()): Deleted[] {
    return sql
      .exec<{ id: number; at: number; title: string; what: string; icon: string }>(
        "SELECT id, at, title, what, icon FROM deleted WHERE who = ? AND at > ? ORDER BY at DESC, id DESC",
        who,
        now - UNDO_MS,
      )
      .toArray()
      .map((row) => ({ ...row, id: String(row.id) }));
  },

  /** All that can still come back, with its rows, the oldest first: for another store to keep (`keep`). No blobs. */
  all(sql: SqlStorage): Binned[] {
    return sql
      .exec<{ id: number; at: number; title: string; what: string; icon: string }>(
        "SELECT id, at, title, what, icon FROM deleted ORDER BY id",
      )
      .toArray()
      .map(({ id, ...shown }) => ({
        ...shown,
        rows: sql
          .exec<{ tbl: string; body: string }>(
            "SELECT tbl, body FROM deleted_row WHERE deleted = ? ORDER BY rowid",
            id,
          )
          .toArray()
          .map(({ tbl, body }) => ({ table: tbl, row: JSON.parse(body) })),
      }));
  },

  /** The rows of one deleted thing of theirs, to look at before it comes back. */
  rows: (sql: SqlStorage, id: string, who = ""): Binned["rows"] =>
    sql
      .exec<{ tbl: string; body: string }>(
        "SELECT tbl, body FROM deleted_row WHERE deleted = (SELECT id FROM deleted WHERE id = ? AND who = ?)",
        Number(id),
        who,
      )
      .toArray()
      .map(({ tbl, body }) => ({ table: tbl, row: JSON.parse(body) })),

  /**
   * Changes every row that waits, whoever deleted it: for a Person who is off what several share. Null takes the row out, and
   * a deleted thing goes with its last row.
   */
  rewrite(sql: SqlStorage, change: (table: string, row: Row) => Row | null) {
    for (const { n, tbl, body } of sql
      .exec<{ n: number; tbl: string; body: string }>("SELECT rowid AS n, tbl, body FROM deleted_row")
      .toArray()) {
      const now = change(tbl, JSON.parse(body));
      if (now) sql.exec("UPDATE deleted_row SET body = ? WHERE rowid = ?", JSON.stringify(now), n);
      else sql.exec("DELETE FROM deleted_row WHERE rowid = ?", n);
    }
    sql.exec("DELETE FROM deleted WHERE id NOT IN (SELECT deleted FROM deleted_row)");
  },

  /** Keeps something that was deleted in another store, for the rest of its 7 days. */
  keep(sql: SqlStorage, { at, title, what, icon, rows }: Binned) {
    const { id } = sql
      .exec<{ id: number }>(
        "INSERT INTO deleted (at, who, title, what, icon) VALUES (?, '', ?, ?, ?) RETURNING id",
        at,
        title,
        what,
        icon,
      )
      .one();
    for (const { table, row } of rows)
      sql.exec(
        "INSERT INTO deleted_row (deleted, tbl, body) VALUES (?, ?, ?)",
        id,
        table,
        JSON.stringify(row),
      );
  },

  /** Puts a deleted thing back as it was. Answers why not, or null. */
  restore(storage: DurableObjectStorage, id: string, who = "", now = Date.now()): string | null {
    const sql = storage.sql;
    const kept = sql
      .exec<{ part: string | null }>(
        "SELECT part FROM deleted WHERE id = ? AND who = ? AND at > ?",
        Number(id),
        who,
        now - UNDO_MS,
      )
      .toArray()[0];
    if (!kept) return gone();
    const part = kept.part ? (JSON.parse(kept.part) as { table: string; id: number }) : null;
    if (part && !sql.exec(`SELECT 1 FROM ${part.table} WHERE id = ?`, part.id).toArray().length)
      return partGone();
    try {
      storage.transactionSync(() => {
        for (const row of sql
          .exec<{ tbl: string; body: string; blob_column: string | null; blob: ArrayBuffer | null }>(
            "SELECT tbl, body, blob_column, blob FROM deleted_row WHERE deleted = ? ORDER BY rowid",
            Number(id),
          )
          .toArray()) {
          const values: Record<string, SqlStorageValue> = JSON.parse(row.body);
          if (row.blob_column) values[row.blob_column] = row.blob;
          const names = Object.keys(values);
          sql.exec(
            `INSERT INTO ${row.tbl} (${names.map((n) => `"${n}"`).join(", ")}) VALUES (${names.map(() => "?").join(", ")})`,
            ...Object.values(values),
          );
        }
        sql.exec("DELETE FROM deleted WHERE id = ?", Number(id));
      });
    } catch (error) {
      if (/UNIQUE constraint/.test(String(error))) return taken();
      throw error;
    }
    return null;
  },

  /** Nothing of this Person stays, in a store several share. */
  forget: (sql: SqlStorage, who: string) => {
    sql.exec("DELETE FROM deleted WHERE who = ?", who);
  },
};

/** After 7 days a deleted thing is gone for good. */
function clear(sql: SqlStorage, now: number) {
  sql.exec("DELETE FROM deleted WHERE at <= ?", now - UNDO_MS);
}
