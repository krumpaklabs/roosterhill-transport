import type { DrawnCard, DrawnPage } from "./look";
import type { MayLines } from "./may";

/**
 * One page, window or chat card to hold beside its drawing (`pnpm drawn <connector>`, docs/parts.md). A Connector lists
 * its own in `test/drawn.ts` as `drawn`, each made by the code that makes the real one, from made-up data that says what
 * the drawing says.
 */
export type Drawn = {
  /** What it is, "Log weight"; also the picture's file name. */
  name: string;
  /** What an assistant may do there: then its page has the window "may" (`may()`, docs/mcp.md). */
  may?: MayLines;
  /** A page that is another place in the menu than the Connector's own, by its part of the address ("lights"). */
  sub?: string;
  /** The window to open on the page, by its id. */
  window?: string;
  /** The page in the tap version ("Meals"), or the chat card's caption ("Safe to spend"). None: nothing to hold it beside. */
  drawing?: string;
  /** Where that drawing is, when it isn't with the whole app's: the folder beside them ("trip-planner"). */
  folder?: string;
  /** The tab to go to there, by its name in the tap version (`data-tab` in its file). */
  drawnTab?: string;
  /** The window to open there, by its name in the tap version (`data-win` in its file). */
  drawnWindow?: string;
} & ({ /** The page the Connector sends. */ shows: DrawnPage; card?: undefined } | Card);

/** What it sends to a chat. */
type Card = { card: DrawnCard; shows?: undefined };
