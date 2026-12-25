// The Agent's tools as they are since 25 December 2026: fewer, each with a clear job, and the old names for two weeks.

import { exports } from "cloudflare:workers";
import type { Connector } from "@roosterhill/connector";
import { lettersIn, listFaults } from "@roosterhill/connector/tool-list";
import { expect, it } from "vitest";
import { OLD_NAMES } from "../src/old-names";
import { TOOLS } from "../src/tools";
import { QUESTIONS } from "./questions";

const transport = exports.default as unknown as Required<Pick<Connector, "call" | "renamed">>;
const me = { email: "list@example.com" };

it("answers each question, and says in few words what each tool and argument is for", () => {
  expect(listFaults(TOOLS, QUESTIONS, OLD_NAMES)).toEqual([]);
  expect(lettersIn(TOOLS)).toBeLessThan(5_500);
});

it("keeps or removes one thing at a time, and never guesses which", async () => {
  for (const [tool, args] of [
    ["save", {}],
    ["save", { country: "RS", route: { name: "Work", from: "a", to: "b" } }],
    ["save", { stop: { id: "a", name: "Overtoom" } }],
    ["remove", {}],
    ["remove", { stop_id: "a", route: "Work" }],
  ] as const)
    expect((await transport.call(me, tool, args)).isError, JSON.stringify(args)).toBe(true);
});

it("still does what the old names say, as the Hub calls them", async () => {
  expect(await transport.renamed("save_stop", { stop_id: "a", name: "Overtoom", lat: 1, lon: 2 })).toEqual({
    tool: "save",
    args: { stop: { id: "a", name: "Overtoom", lat: 1, lon: 2 } },
  });
  expect(await transport.renamed("remove_route", { name: "Work" })).toEqual({
    tool: "remove",
    args: { route: "Work" },
  });
  const now = await transport.renamed("set_country", { country: "RS" });
  expect((await transport.call(me, now?.tool ?? "", now?.args ?? {})).text).toContain("Serbia");
});
