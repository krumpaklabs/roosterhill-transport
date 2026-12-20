// Reading a tool's arguments. An Agent's input is checked against the tool's schema by the Hub, but a Connector still
// reads it defensively: a wrong value is a clear error for the Agent, never a thrown exception or a guess.

/** Thrown for an argument that is missing or of the wrong kind; a Connector turns it into an error result. */
export class ArgError extends Error {}

export function str(args: Record<string, unknown>, name: string): string;
export function str(args: Record<string, unknown>, name: string, optional: true): string | undefined;
export function str(args: Record<string, unknown>, name: string, optional = false) {
  const value = args[name];
  if (value === undefined || value === null || value === "") {
    if (optional) return undefined;
    throw new ArgError(`${name} is required.`);
  }
  if (typeof value !== "string") throw new ArgError(`${name} must be text.`);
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

export function list(args: Record<string, unknown>, name: string): unknown[] {
  const value = args[name];
  if (!Array.isArray(value)) throw new ArgError(`${name} must be a list.`);
  return value;
}

export function obj(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new ArgError(`${name} must be an object.`);
  return value as Record<string, unknown>;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A day as YYYY-MM-DD; today in the Netherlands when it is left out. */
export function day(args: Record<string, unknown>, name: string, now = new Date()): string {
  const value = str(args, name, true);
  if (value === undefined) return today(now);
  if (!DATE.test(value) || Number.isNaN(Date.parse(value)))
    throw new ArgError(`${name} must be a date like 2026-12-19.`);
  return value;
}

/** Today's date in Amsterdam, as YYYY-MM-DD. */
export function today(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(now);
}
