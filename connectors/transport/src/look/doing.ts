// What every button of the pages takes and answers, and the stop a form names.
import type { ActionResult } from "@roosterhill/connector";
import { ArgError } from "@roosterhill/connector/args";
import { say } from "../words/words";
import { spotIn } from "./bits";
import { field } from "./fields";
import type { Tools } from "./plan/plans";

export type Fields = Record<string, string>;
export type Doing = (tools: Tools, fields: Fields) => Promise<ActionResult>;

/** A stop id as Transitous gives it: no spaces, and short. */
const STOP_ID = /^[^\s]{3,200}$/;

export function stopIn(fields: Fields) {
  const id = fields.id ?? "";
  if (!STOP_ID.test(id)) throw new ArgError(say("Search for the stop again."));
  return { id, name: field(fields, "name", say("Stop or station")), at: spotIn(fields.at ?? "") };
}
