// Reading a tool's arguments. An Agent's input is checked against the tool's schema by the Hub, but a Connector still
// reads it defensively: a wrong value is a clear error for the Agent, never a thrown exception or a guess.

/** Thrown for an argument that is missing or of the wrong kind; a Connector turns it into an error result. */
export class ArgError extends Error {}

/** The longest text and the longest list a tool reads, unless it names a limit of its own. */
export const TEXT_MAX = 2000;
export const LIST_MAX = 200;

/** Text, trimmed. Longer than `max` (2,000 characters unless the tool says otherwise) is refused, never cut. */
export function str(args: Record<string, unknown>, name: string, optional?: false, max?: number): string;
export function str(
  args: Record<string, unknown>,
  name: string,
  optional: true,
  max?: number,
): string | undefined;
export function str(args: Record<string, unknown>, name: string, optional = false, max = TEXT_MAX) {
  const value = args[name];
  if (value === undefined || value === null || value === "") {
    if (optional) return undefined;
    throw new ArgError(`${name} is required.`);
  }
  if (typeof value !== "string") throw new ArgError(`${name} must be text.`);
  if (value.length > max)
    throw new ArgError(`${name} is too long: at most ${max.toLocaleString("en-GB")} characters.`);
  return value.trim();
}

export function num(args: Record<string, unknown>, name: string): number;
export function num(args: Record<string, unknown>, name: string, optional: true): number | undefined;
export function num(args: Record<string, unknown>, name: string, optional = false) {
  const value = args[name];
  if (value === undefined || value === null) {
    if (optional) return undefined;
    throw new ArgError(`${name} is required.`);
  }
  if (typeof value !== "number" || !Number.isFinite(value)) throw new ArgError(`${name} must be a number.`);
  return value;
}

/** A list of at most `max` items (200 unless the tool says otherwise). */
export function list(args: Record<string, unknown>, name: string, max = LIST_MAX): unknown[] {
  const value = args[name];
  if (!Array.isArray(value)) throw new ArgError(`${name} must be a list.`);
  if (value.length > max) throw new ArgError(`${name} is too long: at most ${max} items.`);
  return value;
}

export function obj(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new ArgError(`${name} must be an object.`);
  return value as Record<string, unknown>;
}

/** A day that is there, as YYYY-MM-DD: not 2026-02-31, which can't be written on a page. */
export function isDate(text: string): boolean {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(text) : Number.NaN;
  return !Number.isNaN(at) && new Date(at).toISOString().startsWith(text);
}

/** A day as YYYY-MM-DD; today in the Netherlands when it is left out. */
export function day(args: Record<string, unknown>, name: string, now = new Date()): string {
  const value = str(args, name, true);
  if (value === undefined) return today(now);
  if (!isDate(value)) throw new ArgError(`${name} must be a date like 2026-12-19.`);
  return value;
}

/** Today's date in Amsterdam, as YYYY-MM-DD. */
export function today(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(now);
}
