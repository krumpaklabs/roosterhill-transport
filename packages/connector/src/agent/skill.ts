// A Connector's skill in two layers: a short text the Agent always reads, and a page for each bigger job, read only when
// that job comes up. Every rule on what never to do stands in the short text.

import type { ToolResult } from "../index";

export type Skill = {
  /** The Connector's id: its folder, and the prefix of its tools. */
  id: string;
  /** The short text, with its `name` and `description` front matter. */
  text: string;
  /** The pages by name: when to read one ("planning a week"), and what it says. */
  pages?: Record<string, { when: string; text: string }>;
};

const pagesOf = (skill: Skill) => Object.entries(skill.pages ?? {});

/** The short text, with where each page is, both ways an Agent can get at it. */
function skillText(skill: Skill): string {
  const pages = pagesOf(skill);
  if (!pages.length) return skill.text;
  const list = pages.map(([name, { when }]) => `- ${when}: ${name}`).join("\n");
  return `${skill.text.trimEnd()}

## Read first, when it comes up

These jobs have a page of their own. Read it before you start on one: references/<name>.md of this skill, or
${skill.id}_guide with about: "<name>".

${list}
`;
}

/** The skill's files, as the Hub serves them over MCP Skills. */
export const skillFiles = (skill: Skill): Record<string, string> => ({
  [`${skill.id}/SKILL.md`]: skillText(skill),
  ...Object.fromEntries(
    pagesOf(skill).map(([name, { text }]) => [`${skill.id}/references/${name}.md`, text]),
  ),
});

/** What the `guide` tool takes: nothing for the short text, or the name of a page. */
export const guideInput = (skill: Skill) => ({
  type: "object" as const,
  properties: pagesOf(skill).length
    ? {
        about: {
          type: "string",
          enum: pagesOf(skill).map(([name]) => name),
          description: `One job in full: ${pagesOf(skill)
            .map(([name, { when }]) => `${name} (${when.toLowerCase()})`)
            .join(", ")}. Left out: the short guide to everything.`,
        },
      }
    : {},
});

/** The `guide` tool's answer, for Agents without MCP Skills: the same text, without its front matter. */
export function guideAnswer(skill: Skill, args: Record<string, unknown>): ToolResult {
  const { about } = args;
  if (about === undefined) return { text: skillText(skill).replace(/^---[\s\S]*?---\n+/, "") };
  const page = pagesOf(skill).find(([name]) => name === about);
  if (page) return { text: page[1].text };
  return {
    text: `about must be ${pagesOf(skill)
      .map(([name]) => name)
      .join(", ")}, or left out.`,
    isError: true,
  };
}
