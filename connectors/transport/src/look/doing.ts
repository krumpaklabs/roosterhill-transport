// What every button of the new pages takes and answers, and the stop a form names.
import type { ActionResult } from "@roosterhill/connector";
import { ArgError } from "@roosterhill/connector/args";
import { field } from "../page/actions";
import { spotIn } from "./bits";
import type { Tools } from "./plan/plans";

export type Fields = Record<string, string>;
export type Doing = (tools: Tools, fields: Fields) => Promise<ActionResult>;

/** A stop id as Transitous gives it: no spaces, and short. */
const STOP_ID = /^[^\s]{3,200}$/;

export function stopIn(fields: Fields) {
  const id = fields.id ?? "";
  if (!STOP_ID.test(id)) throw new ArgError("Search for the stop again.");
  return { id, name: field(fields, "name", "Stop or station"), at: spotIn(fields.at ?? "") };
}
