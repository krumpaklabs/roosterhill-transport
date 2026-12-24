import type { ConnectorTool, MayLines } from "@roosterhill/connector";

/** What an Agent may do here, line by line, as the Person sets it (docs/mcp.md, Guardrails). */
export const MAY = {
  see: { says: "See departures and journeys", icon: "search", looks: true },
  follow: { says: "Follow a journey", icon: "play" },
  saved: { says: "Save or remove stops and routes", icon: "map-pin" },
} satisfies MayLines;

/** A tool of this Connector, under one of those lines. */
export type Tool = ConnectorTool<keyof typeof MAY>;
