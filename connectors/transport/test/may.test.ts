import { mayFaults } from "@roosterhill/connector";
import { expect, it } from "vitest";
import { MAY } from "../src/may";
import { TOOLS } from "../src/tools";

it("puts every tool under the guardrail that says what it does", () => {
  expect(mayFaults(TOOLS, MAY)).toEqual([]);
});
