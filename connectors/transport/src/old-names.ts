// The tools that got another name on 25 December 2026, which go on working for two weeks (packages/connector, old-names.ts).
// DELETE this file after 10 January 2027, with its lines in index.ts.

import type { OldNames } from "@roosterhill/connector/old-names";

export const OLD_NAMES: OldNames = {
  save_stop: { tool: "save", args: ({ stop_id, ...stop }) => ({ stop: { id: stop_id, ...stop } }) },
  save_route: { tool: "save", args: (route) => ({ route }) },
  set_country: { tool: "save", args: ({ country }) => ({ country }) },
  remove_stop: { tool: "remove", args: ({ stop_id }) => ({ stop_id }) },
  remove_route: { tool: "remove", args: ({ name }) => ({ route: name }) },
};
