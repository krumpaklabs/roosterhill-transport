import { ArgError } from "./args";
import type { ToolResult } from "./index";
import { OutsideError } from "./outside";

/** A tool's answer as JSON, without spaces: an Agent reads it as well, and pays for every letter. */
export const json = (value: unknown): ToolResult => ({ text: JSON.stringify(value) });

/** A tool's answer when it couldn't do what was asked: the reason, for the Agent to pass on or fix. */
export const problem = (text: string): ToolResult => ({ text, isError: true });

/**
 * What a tool answers when its work threw: the message of a failure the Agent can do something about (a wrong
 * argument, a source that was slow or sent too much, or one the Connector names with `also`). Anything else is a
 * bug and is thrown on, so its text never reaches an Agent.
 */
export function failed(error: unknown, also?: (error: unknown) => string | undefined): ToolResult {
  if (error instanceof ArgError || error instanceof OutsideError) return problem(error.message);
  const said = also?.(error);
  if (said !== undefined) return problem(said);
  throw error;
}
