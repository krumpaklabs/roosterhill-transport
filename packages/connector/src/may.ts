// What an assistant may do with a Connector: its guardrails (docs/mcp.md, ADR 0017). A Connector names a few lines
// in plain words and puts each of its tools under one; the Person sets each line, and the Hub enforces it.

import type { Caller } from "./index";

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

/** What a tool says about itself for its guardrail. Both are required, so a new tool can't forget them. */
export type Guarded<Line extends string = string> = {
  /** The line of the Connector's guardrails (`may()`) it falls under. */
  line: Line;
  kind: Kind;
};

/** What a line is set to: as the Person set it, or as it starts. One that only looks can't ask. */
export function mayOf(line: MayLine, set: May | undefined): May {
  if (set === "never") return "never";
  if (line.looks) return "allow";
  if (set === "allow" || set === "ask") return set;
  return line.start ?? "allow";
}

/**
 * Whether what a caller asks of another Connector (Meals logs a weight in Fitness) falls under a line that is on Allow
 * there. The Person's own press on a page always does: only an Agent's call comes with `caller.may`.
 */
export const agentMay = (caller: Caller, connector: string, line: string): boolean =>
  !caller.may || (caller.may[connector]?.includes(line) ?? false);

/** Names of tools that write, whatever they say of themselves. */
const WRITES =
  /^(add|set|save|delete|remove|change|create|log|move|mark|rate|send|restore|import|link|disconnect|leave|vote|use|watch)_|_set(_|$)/;

/**
 * What is wrong with how a Connector's tools are guarded, in words; every Connector's tests expect nothing. The compiler
 * already refuses a tool without a line, or under one that isn't there.
 */
export function mayFaults(tools: ({ name: string } & Guarded)[], lines: MayLines): string[] {
  const found: string[] = [];
  for (const { name, line, kind } of tools) {
    if ((kind === "look") !== (lines[line]?.looks ?? false))
      found.push(`${name} is "${kind}", under "${lines[line]?.says}"`);
    if (kind === "look" && WRITES.test(name)) found.push(`${name} says it only looks`);
  }
  for (const [id, { says }] of Object.entries(lines))
    if (!tools.some((t) => t.line === id)) found.push(`No tool is under "${says}"`);
  return found;
}
