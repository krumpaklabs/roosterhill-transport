// The page vocabulary: the blocks a Connector's page is made of. The Connector gives the data and the Hub draws it
// (connector page kit), so every page looks and works alike. What goes in a card or a window is in part.ts.
import type { CardBlock } from "./card";
import type { Control } from "./control";
import type { Tag } from "./part";
import type { PhotosBlock } from "./photos";
import type { PlanMapBlock } from "./transit";
import type { PageWindow } from "./window";

export type { CardBlock } from "./card";
export type { Control, Wait } from "./control";
export type { Part, Tag } from "./part";
export type { AddressPart, GuidePart, NothingPart, Row, RowsPart } from "./rows";
export type { PageWindow, WindowField } from "./window";

/**
 * The blocks a Connector's page is made of, from the connector page kit: the Connector gives the data, the Hub draws
 * them with @roosterhill/ui, so every page looks and works alike. All text is drawn as text, never as HTML.
 */
export type Block =
  | { kind: "facts"; title: string; note?: string; items: { label: string; value: string }[] }
  | { kind: "empty"; title: string; text: string }
  | CardBlock
  | PhotosBlock
  | PlanMapBlock
  /** Text the Person copies somewhere else, such as a public key, shown read-only with a Copy button. */
  | { kind: "copy"; title: string; note?: string; label: string; value: string }
  /**
   * A form that posts to the Connector's `act` (ConnectorWithActions), as `action` with its fields. A form with no
   * fields is a button. The Hub checks the post came from the Dashboard itself.
   */
  | {
      kind: "form";
      title: string;
      note?: string;
      action: string;
      fields: Field[];
      submit: string;
    };

/** One field of a page form: a line of text. */
export type Field = {
  name: string;
  label: string;
  placeholder?: string;
  hint?: string;
  required?: boolean;
};

/**
 * A Connector's page: a line under its title, then its blocks in order. A sub page (/c/<id>/<sub>) also gives its own
 * `title`, shown after the Connector's name in the breadcrumb.
 */
export type ConnectorPage = {
  title?: string;
  lede?: string;
  /** Tags in a line under the title (a recipe's Batch of 4, 35 min, In the plan 4 times). */
  tags?: Tag[];
  /** Controls of the modern kit beside the title (a switch, a round search button). */
  controls?: Control[];
  blocks: Block[];
  /** The page's pop-up windows (modern kit). */
  windows?: PageWindow[];
  /** A small line at the bottom crediting the data's source, by its https address; TMDB with its own logo and `note`. */
  credit?: { text: string; href: string; logo?: "tmdb"; note?: string };
  /**
   * A page that takes the whole screen (a workout in progress): no menu, a close button to `close`, the title with a
   * line under it, a clock counting up from `since` (ms since 1970) and a progress bar (0 to 100).
   */
  focus?: { close: string; detail?: string; since?: number; progress?: number };
};
