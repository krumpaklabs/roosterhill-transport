// What Transport puts on Home, for the Hub's own pages beside their drawings (`pnpm drawn hub`).
import { transportHome } from "../src/look/home";
import { NOW } from "./made-up";
import { AT_HOME, person, tap } from "./people";

const planning = await person();
await tap(planning, "go", { destination: "Work", ...AT_HOME });

export const journey = await transportHome(planning.store, { panels: ["journey"], week: "2026-12-21" }, NOW);
