// A Person's real store in the memory of Node, for what isn't run in the Workers runtime: the pages of `pnpm drawn`.
import { TransportStore, type transportStoreFor } from "../src/store";

type Row = Record<string, unknown>;
type Database = { prepare(sql: string): { all(...values: unknown[]): Row[] } };
const { process } = globalThis as unknown as {
  process: { getBuiltinModule(name: "node:sqlite"): { DatabaseSync: new (at: string) => Database } };
};

/** An empty store of nobody. Its answers are the real ones, only not over RPC. */
export function storeInMemory() {
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  const db = new DatabaseSync(":memory:");
  const exec = (sql: string, ...values: unknown[]) => {
    const rows = db.prepare(sql).all(...values);
    return { toArray: () => rows, one: () => rows[0] };
  };
  let wake: () => unknown = () => undefined;
  const nothing = async () => null;
  const ctx = {
    blockConcurrencyWhile: (work: () => unknown) => {
      wake = work;
    },
    storage: {
      sql: { exec },
      transactionSync: (work: () => unknown) => work(),
      setAlarm: nothing,
      getAlarm: nothing,
      deleteAlarm: nothing,
    },
  };
  const store = new TransportStore(ctx as unknown as DurableObjectState, {} as Env);
  // Outside the Workers runtime the base class keeps nothing, so the store gets its storage here, then its tables.
  Object.assign(store, { ctx });
  wake();
  return store as unknown as ReturnType<typeof transportStoreFor>;
}
