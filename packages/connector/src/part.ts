// The parts of a card or a window: rows, bars, buttons, a globe, a workout's sets and the rest.
import type { Colour } from "./colours";
import type { Control } from "./control";
import type { DayPricesPart } from "./day-prices";
import type { DaysPart } from "./days";
import type { ExercisePart } from "./exercise";
import type { BigPart, FiguresPart } from "./figures";
import type { GlobePart, StampsPart } from "./globe";
import type { LiftsPart } from "./lifts";
import type { LightingPart } from "./lights";
import type { LinePart } from "./line";
import type { MacrosPart } from "./macros";
import type { MoneyPart } from "./money";
import type { NarrowPart } from "./narrow";
import type { NumbersPart } from "./numbers";
import type { PhotoCard } from "./photo-card";
import type { OnePart, RowsPart } from "./rows";
import type { ScanPart } from "./scan";
import type { ThingsPart } from "./things";
import type { TilesPart } from "./tiles";
import type { TitlesPart } from "./titles";
import type { JourneyPart, StationPart, TimelinePart } from "./transit";
import type { WindowField } from "./window";

/**
 * A small label: grey, amber (`acc`), green (`good`) or red (`bad`). `big` draws it taller, as a state at a row's end;
 * `icon` draws a small icon before the words (a flight's bags); `colour` tints it (a Bank category).
 */
export type Tag = {
  text: string;
  tone?: "acc" | "good" | "bad";
  big?: boolean;
  icon?: string;
  colour?: Colour;
};

/** One part of a card or a window. */
export type Part =
  /** `prices` sets each value larger, as a price to compare, close under a line of text above (a leg's flights). */
  | RowsPart
  | OnePart
  | MacrosPart
  | StationPart
  | JourneyPart
  | { kind: "panel"; parts: Part[] }
  /**
   * Parts side by side; `side` keeps the first column narrow (a small globe beside a trip's stops); `media`: the
   * first is a narrow photo beside the rest (a recipe in the chat); `aside`: the first fills the width beside a
   * narrow column (the passport's globe beside its totals); `pair`: each column a card of its own, the second wider
   * (Bank's balance beside This month); `summary`: a big figure beside a line of bars (a day's kcal beside its macros).
   */
  | { kind: "columns"; columns: Part[][]; look?: "side" | "media" | "aside" | "pair" | "summary" }
  | BigPart
  | {
      kind: "bars";
      /** `rows`: one bar a row with a line between, as Bank's spending by category; `inline`: side by side, each
       * figure over its bar (a day's macros); `sets`: a line each, close together (sets for each muscle). */
      look?: "rows" | "inline" | "sets";
      bars: {
        label: string;
        value: number;
        target: number;
        unit: string;
        /** `ink` is a black bar (a month's spending within its usual), the others coloured. */
        tone?: "acc" | "good" | "violet" | "ink";
        /** A thing's own colour, for the bar and a dot before its label (a Bank category); wins over `tone`. */
        colour?: Colour;
        /** The figure as written in place of `value / target unit` (€312), with a grey `note` after it (usual €360). */
        shown?: string;
        note?: string;
      }[];
    }
  /** Buttons, with a label over them, or beside them with `inline` (Measurements, this week · Log this week). */
  | {
      kind: "controls";
      label?: string;
      inline?: boolean;
      controls: Control[];
      /** Tags after the controls (Suggested for you), and one at the line's far end (Updates by itself). */
      tags?: Tag[];
      end?: Tag;
    }
  /** Tags in a line, with a grey note after them (from seriouseats.com). */
  | { kind: "tags"; tags: Tag[]; note?: string }
  | FiguresPart
  | {
      kind: "week";
      days: {
        name: string;
        href?: string;
        today?: boolean;
        past?: boolean;
        cook?: boolean;
        cells: { label: string; value: string; href?: string; empty?: boolean }[];
        foot?: string;
        done?: boolean;
      }[];
    }
  | TilesPart
  | TitlesPart
  | NarrowPart
  | ScanPart
  | { kind: "chips"; label?: string; chips: { label: string; on?: boolean }[]; empty?: string }
  /**
   * A line of text: `muted` grey, `label` a small heading, `acc` or `good` coloured; `good-note` sits in a soft green
   * box (a price that came down), and `small` is fine print (a source's credit). `href` makes it a link to one of the Connector's pages or its Settings section.
   */
  | {
      kind: "text";
      text: string;
      /** Words in bold before it (Next time:). */
      lead?: string;
      muted?: boolean;
      tone?: "acc" | "good" | "good-note" | "soft-note" | "small";
      label?: boolean;
      href?: string;
      /** Bold, as a value under a `label` (an app id). */
      strong?: boolean;
    }
  | DaysPart
  | LiftsPart
  | LightingPart
  | ExercisePart
  | LinePart
  /** One wide photo (a trip's place) with its credit, an empty frame without one; `file`, a Connector's own, is square. */
  | { kind: "photo"; photo?: PhotoCard["photo"]; file?: string }
  | GlobePart
  | StampsPart
  /**
   * Work sets to tick off, each with its weight and reps editable (a live workout). The tick posts `form` with the
   * set's `kg` and `reps` fields; on a done set it posts `undo` instead.
   */
  | {
      kind: "sets";
      label?: string;
      sets: {
        n: number;
        kg?: number;
        reps: number;
        done: boolean;
        form: { action: string; fields?: Record<string, string> };
        undo: { action: string; fields?: Record<string, string> };
      }[];
    }
  /**
   * A countdown ring (a rest between sets) to `until`, a time in ms since 1970, out of `total` seconds. When it ends the
   * page is asked for again. `next` shows what comes after it.
   */
  | {
      kind: "timer";
      label: string;
      until: number;
      total: number;
      controls: Control[];
      next?: { label: string; kg?: number; reps: number };
    }
  | NumbersPart
  | ThingsPart
  /**
   * A small form right in the card (a home airport to pick). With `auto` it sends itself as soon as a choice changes
   * (with "typing", also a moment after the last letter: a search), and its button shows only without a script.
   */
  | { kind: "form"; action: string; fields: WindowField[]; submit: string; auto?: boolean | "typing" }
  /**
   * A whole-width link with an icon in an amber tile, a title, a line under it and a word at its end (Your passport,
   * Open). It sits on the page in a card of its own.
   */
  | { kind: "strip"; href: string; icon: string; title: string; detail?: string; go: string }
  /**
   * Big photo cards in a grid (trips): a photo with its credit, a title with a tag, a big figure with a line beside
   * it, and an `ask` under them (Did you fly this?) with its buttons. Without a photo the card shows an empty frame.
   */
  | { kind: "cards"; cards: PhotoCard[]; empty?: string }
  /**
   * A list to pick one from (a country), in groups (Recent, All countries), with a search over it as you type: a
   * tap posts `action` with `name` set to the row's value. The chosen row has a check.
   */
  | {
      kind: "pick";
      label: string;
      action: string;
      name: string;
      search?: string;
      groups: { label: string; items: { value: string; label: string; on?: boolean }[] }[];
    }
  | TimelinePart
  | DayPricesPart
  | MoneyPart;
