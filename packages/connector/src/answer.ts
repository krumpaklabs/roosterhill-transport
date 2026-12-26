import { ArgError } from "./args";
import type { ActionResult, ToolResult } from "./index";
import { OutsideError } from "./outside";
import { say } from "./words/shared";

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

/** What each button of a Connector's page does, by the name of its action. */
export type Actions<On> = Record<string, (on: On, fields: Record<string, string>) => Promise<ActionResult>>;

/**
 * Does what a button asks. What couldn't be done comes back as a line on the page, as a tool's would (`failed`); a bug
 * is thrown on.
 */
export async function doAction<On>(
  actions: Actions<On>,
  on: On,
  action: string,
  fields: Record<string, string>,
  also?: (error: unknown) => string | undefined,
): Promise<ActionResult> {
  const doing = Object.hasOwn(actions, action) ? actions[action] : undefined;
  if (!doing) return { notice: { kind: "error", text: say("That button isn't known.") } };
  try {
    return await doing(on, fields);
  } catch (error) {
    return { notice: { kind: "error", text: failed(error, also).text } };
  }
}
