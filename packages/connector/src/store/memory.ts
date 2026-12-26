// A Durable Object's real code on Node's own SQLite, for what isn't run in the Workers runtime: the pages of `pnpm drawn`.

type Row = Record<string, unknown>;
type Database = { prepare(sql: string): { all(...values: unknown[]): Row[] } };
type Made<S> = new (ctx: DurableObjectState, env: never) => S;

// SQLite in Node takes and gives bytes as Uint8Array, in Workers as ArrayBuffer.
const toNode = (value: unknown) => (value instanceof ArrayBuffer ? new Uint8Array(value) : value);
const toWorkers = (value: unknown) => (value instanceof Uint8Array ? value.slice().buffer : value);
const rowOf = (row: Row): Row =>
  Object.fromEntries(Object.entries(row).map(([name, value]) => [name, toWorkers(value)]));

function sqlInMemory() {
  const { process } = globalThis as unknown as {
    process: { getBuiltinModule(name: "node:sqlite"): { DatabaseSync: new (at: string) => Database } };
  };
  const db = new (process.getBuiltinModule("node:sqlite").DatabaseSync)(":memory:");
  const exec = (query: string, ...values: unknown[]) => {
    const rows = db
      .prepare(query)
      .all(...values.map(toNode))
      .map(rowOf);
    return { toArray: () => rows, one: () => rows[0], [Symbol.iterator]: () => rows[Symbol.iterator]() };
  };
  return { exec } as unknown as SqlStorage;
}

/** An empty one, of nobody, and its tables. Its answers are the real ones, only not over RPC. No alarm ever goes off. */
export function inMemory<S extends object>(Store: Made<S>, env: object = {}): { made: S; sql: SqlStorage } {
  const sql = sqlInMemory();
  const nothing = async () => null;
  const wakes: (() => unknown)[] = [];
  const ctx = {
    blockConcurrencyWhile: (work: () => unknown) => {
      wakes.push(work);
    },
    storage: {
      sql,
      transactionSync: (work: () => unknown) => work(),
      setAlarm: nothing,
      getAlarm: nothing,
      deleteAlarm: nothing,
    },
  };
  const made = new Store(ctx as unknown as DurableObjectState, env as never);
  // Outside the Workers runtime the base class keeps nothing, so it gets its storage here, then its tables.
  Object.assign(made, { ctx, env });
  for (const wake of wakes) wake();
  return { made, sql };
}
