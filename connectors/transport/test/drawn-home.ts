// What Transport puts on Home, for the Hub's own pages beside their drawings (`pnpm drawn hub`).
import { transportHome } from "../src/look/home";
import { NOW } from "./made-up";
import { person, tap } from "./people";

const planning = await person();
await tap(planning, "route-open", { route: "Work" });
await tap(planning, "go", { route: "Work" });

export const journey = await transportHome(
  planning.store,
  planning.planner,
  { panels: ["journey"], week: "2026-12-21" },
  NOW,
);
