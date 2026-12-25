// What is checked of every Connector's list of tools (docs/mcp.md, Tools): an assistant reads the whole list in every chat
// and picks from it by the words alone, so it stays short and says what each tool is for. Only for tests.

import type { OldNames } from "../agent/old-names";
import type { ConnectorTool } from "../index";

/** What a Person asks, and the tool that should answer. `was`: the tool that did before, when it was another. */
export type Question = { asks: string; tool: string; args?: Record<string, unknown>; was?: string };

/** The letters of the list as an assistant reads it: about four to a token. */
export const lettersIn = (tools: ConnectorTool[]): number =>
  JSON.stringify(
    tools.map(({ name, title, description, inputSchema }) => ({ name, title, description, inputSchema })),
  ).length;

/** What is wrong with a Connector's list of tools, in words; every Connector's tests expect nothing. */
export function listFaults(tools: ConnectorTool[], questions: Question[], oldNames: OldNames = {}): string[] {
  const found: string[] = [];
  const takes = (tool: string) => tools.find((t) => t.name === tool)?.inputSchema;
  for (const { name, description, inputSchema } of tools) {
    if ((description.match(/[.](\s|$)/g)?.length ?? 0) > 3) found.push(`${name} takes over three sentences`);
    if (/claude|chatgpt|gemini/i.test(JSON.stringify({ description, inputSchema })))
      found.push(`${name} names an assistant`);
    // A list of things explains itself in what each of them takes.
    for (const [arg, schema] of Object.entries(inputSchema.properties ?? {}))
      if (!(schema as { description?: string }).description && !("items" in (schema as object)))
        found.push(`${name} doesn't explain ${arg}`);
    if (name !== "guide" && !questions.some((q) => q.tool === name)) found.push(`No question is for ${name}`);
  }
  for (const { asks, tool, args = {}, was } of questions) {
    const schema = takes(tool);
    if (!schema) found.push(`"${asks}": there is no ${tool}`);
    for (const arg of Object.keys(args))
      if (schema && !(arg in (schema.properties ?? {}))) found.push(`"${asks}": ${tool} takes no ${arg}`);
    for (const arg of schema?.required ?? [])
      if (!(arg in args)) found.push(`"${asks}": ${tool} needs ${arg}`);
    // What an assistant's app still knows by its old name goes on working.
    if (was && !takes(was) && !oldNames[was]) found.push(`"${asks}": ${was} no longer works`);
  }
  for (const [name, { tool }] of Object.entries(oldNames)) {
    if (takes(name)) found.push(`${name} is an old name, and still listed`);
    if (!takes(tool)) found.push(`${name} became ${tool}, which isn't there`);
  }
  return found;
}
