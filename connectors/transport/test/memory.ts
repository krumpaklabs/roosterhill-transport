// A Person's real store in the memory of Node, for the pages of `pnpm drawn`.
import { inMemory } from "@roosterhill/connector/testing/memory";
import { TransportStore, type transportStoreFor } from "../src/store";

/** An empty store of nobody. */
export const storeInMemory = () =>
  inMemory(TransportStore).made as unknown as ReturnType<typeof transportStoreFor>;
