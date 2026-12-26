// What an assistant may do with a Connector: its guardrails (docs/mcp.md, ADR 0017). A Connector names a few lines
// in plain words and puts each of its tools under one; the Person sets each line, and the Hub enforces it.

import type { JsonSchema } from "./index";
import type { Language } from "./words/language";
import { say } from "./words/shared";

/**
 * What a tool does, so that an assistant's app knows too: only looks, changes something of the Person's own, deletes or
 * replaces it, shows something to someone else (`share`), or does something outside RoosterHill (`act`: a lamp, a bank).
 */
export type Kind = "look" | "change" | "delete" | "share" | "act";

/** What the Person set a line to: go ahead, ask me first, or never. */
export type May = "allow" | "ask" | "never";

/** One line of the list, as the Person reads it. */
export type MayLine = {
  /** "See balances and payments": what it allows, in the Person's words. */
  says: string;
  icon: string;
  /** Its tools only look: there is nothing to ask first, so it is allowed or never. */
  looks?: true;
  /**
   * What it is until the Person sets it: "ask" for deleting, what others see, and what acts for them elsewhere. Taking
   * out what is as easily put back (a stop, an item on a list) can stay under a line that starts at Allow.
   */
  start?: "ask";
  /** The place in the menu whose window shows it, by its part of the address, when that isn't the Connector's own ("lights"). */
  sub?: string;
};

/** A Connector's lines by name, in the order they are shown. */
export type MayLines<Line extends string = string> = Record<Line, MayLine>;

/** The line of what other people get to see. */
export const SHARES = {
  get says() {
    return say("Anything others can see");
  },
  icon: "users",
  start: "ask",
} satisfies MayLine;

/** The line of the tools that delete. */
export const DELETES = {
  get says() {
    return say("Delete|what an assistant may");
  },
  icon: "trash-2",
  start: "ask",
} satisfies MayLine;

/** What a tool says about itself for its guardrail. Both are required, so a new tool can't forget them. */
export type Guarded<Line extends string = string> = {
  /** The line of the Connector's guardrails (`may()`) it falls under. */
  line: Line;
  /**
   * A line some of its calls fall under as well: what goes on a trip of their own, or on one others see. The Connector's
   * `also()` says which calls, and the stricter of the two lines counts for those.
   */
  also?: Line;
  kind: Kind;
};

/** What a line is set to: as the Person set it, or as it starts. One that only looks can't ask. */
export function mayOf(line: MayLine, set: May | undefined): May {
  if (set === "never") return "never";
  if (line.looks) return "allow";
  if (set === "allow" || set === "ask") return set;
  return line.start ?? "allow";
}

/** The stricter of two. */
export const stricter = (a: May, b: May): May =>
  a === "never" || b === "never" ? "never" : a === "ask" ? a : b;

/**
 * Whom the Hub asks one Connector for on behalf of another: the Person, and on an Agent's call the guardrails that are on
 * Allow, by Connector. Absent when the Person asks themselves, on a page.
 */
export type Asker = { email: string; language?: Language; may?: Record<string, string[]> };

/** Whether that falls under a line that is on Allow there; what the Person does themselves on a page always does. */
export const agentMay = (asker: Asker, connector: string, line: string): boolean =>
  !asker.may || (asker.may[connector]?.includes(line) ?? false);

/** Names of tools that write, whatever they say of themselves. */
const WRITES =
  /^(add|set|save|delete|remove|change|create|log|move|mark|rate|send|restore|import|link|disconnect|leave|vote|use|watch)_|_set(_|$)/;

/**
 * What is wrong with how a Connector's tools are guarded, in words; every Connector's tests expect nothing. The compiler
 * already refuses a tool without a line, or under one that isn't there.
 */
export function mayFaults(
  tools: ({ name: string; inputSchema: JsonSchema; kept?: string[] } & Guarded)[],
  lines: MayLines,
): string[] {
  const found: string[] = [];
  for (const { name, line, also, kind, inputSchema, kept } of tools) {
    const takes = Object.keys(inputSchema.properties ?? {});
    if (takes.length && !kept)
      found.push(`${name} doesn't say which arguments the activity log keeps (kept)`);
    for (const arg of kept ?? [])
      if (!takes.includes(arg)) found.push(`${name} keeps "${arg}", which it doesn't take`);
    if ((kind === "look") !== (lines[line]?.looks ?? false))
      found.push(`${name} is "${kind}", under "${lines[line]?.says}"`);
    if (also && (!lines[also] || lines[also].looks || also === line))
      found.push(`${name} can't fall under "${also}" as well`);
    if (kind === "look" && WRITES.test(name)) found.push(`${name} says it only looks`);
  }
  for (const [id, { says }] of Object.entries(lines))
    if (!tools.some((t) => t.line === id || t.also === id)) found.push(`No tool is under "${says}"`);
  return found;
}
