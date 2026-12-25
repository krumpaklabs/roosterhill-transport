// Tools that got another name. An assistant's app reads the list of tools when it connects and may keep it for days, so an
// old name goes on working for a while: the Hub turns the call into the new tool's before anything else sees it, so the
// guardrails, the log and the card that asks know only the new one. It is never listed, so nobody reads it in every chat.

type Args = Record<string, unknown>;

/** A tool call under the name it has now. */
export type Renamed = { tool: string; args: Args };

/** What each old name is now: the tool, and its arguments made from the old ones (the same ones when left out). */
export type OldNames = Record<string, { tool: string; args?: (old: Args) => Args }>;

/** A call of an old name as the call it is now; null for any other. */
export function renamed(names: OldNames, tool: string, args: Args): Renamed | null {
  const now = Object.hasOwn(names, tool) ? names[tool] : undefined;
  return now ? { tool: now.tool, args: now.args?.(args) ?? args } : null;
}
