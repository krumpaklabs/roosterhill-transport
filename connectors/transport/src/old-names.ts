// The tools that got another name on 25 December 2026, which go on working for two weeks (packages/connector, old-names.ts).
// `save` and `remove` still take a route as they did until 26 December, too.
// DELETE this file after 10 January 2027, with its lines in index.ts and tools.ts.

import type { OldNames } from "@roosterhill/connector/old-names";
import { goal } from "./old-routes";

const goes = ({ name, to }: Record<string, unknown>) => ({ name: goal(String(name)), place: to });

/** A route given to `save` or `remove`, as the destination it became. */
export function withoutRoute(tool: string, { route, ...args }: Record<string, unknown>) {
  if (route === undefined) return args;
  if (tool === "remove") return { ...args, destination: goal(String(route)) };
  return tool === "save" && typeof route === "object" ? { ...args, destination: goes({ ...route }) } : args;
}

export const OLD_NAMES: OldNames = {
  save_stop: { tool: "save", args: ({ stop_id, ...stop }) => ({ stop: { id: stop_id, ...stop } }) },
  save_route: { tool: "save", args: (route) => ({ destination: goes(route) }) },
  set_country: { tool: "save", args: ({ country }) => ({ country }) },
  remove_stop: { tool: "remove", args: ({ stop_id }) => ({ stop_id }) },
  remove_route: { tool: "remove", args: ({ name }) => ({ destination: goal(String(name)) }) },
};
