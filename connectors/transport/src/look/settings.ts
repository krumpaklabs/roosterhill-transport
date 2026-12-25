// Transport on the Hub's Settings: what a journey the Person follows may tell them.
import type { Settings } from "@roosterhill/connector";
import { KINDS, type Kind } from "../follow/notices";
import { line } from "./bits";
import { tellWindow } from "./plan/places-windows";

const TELL = "transport-tell";

export const transportSettings = (quiet: Kind[]): Settings => ({
  tell: {
    row: line("A journey you follow", {
      note: "Only while you follow it",
      icon: "bus",
      href: `#${TELL}`,
    }),
    on: quiet.length < KINDS.length,
  },
  windows: [tellWindow(quiet, TELL)],
});
