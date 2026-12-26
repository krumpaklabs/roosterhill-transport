import type { ConnectorTool, MayLines } from "@roosterhill/connector";
import { say } from "./words/words";

/** What an Agent may do here, line by line, as the Person sets it (docs/mcp.md, Guardrails). */
export const MAY = {
  see: {
    get says() {
      return say("See departures and journeys");
    },
    icon: "search",
    looks: true,
  },
  follow: {
    get says() {
      return say("Follow a journey");
    },
    icon: "play",
  },
  saved: {
    get says() {
      return say("Save or remove stops and destinations");
    },
    icon: "map-pin",
  },
} satisfies MayLines;

/** A tool of this Connector, under one of those lines. */
export type Tool = ConnectorTool<keyof typeof MAY>;
