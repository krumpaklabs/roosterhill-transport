// The page vocabulary (docs/parts.md, "From a Connector"): a page is a tree of pieces, each one of the parts
// in packages/ui/parts with its data. The Hub draws them and checks every link and form (apps/hub/src/look/draw.tsx),
// and its compiler checks that each piece here fits the part it names. All text is drawn as text, never as HTML.
import type { OwnPiece } from "./own/pieces";
import type { DayRange } from "./pieces";

/** Words, a piece, or a few of either. */
export type Inside = string | Piece | (string | Piece)[];

/** Posts to the Connector's `act` (ConnectorWithActions) as `action`, with `fields`. */
export type Send = {
  action: string;
  fields?: Record<string, string>;
  /** A slow one (a flight search): shapes stand on the page while it runs, under this title. */
  wait?: string;
  /** Under that title, what it is waiting for: "Asking the airlines, usually 5 to 10 seconds". */
  meanwhile?: string;
  /** One the AI does: the window with this id opens and says so (its `working`), with a Stop, until the answer is in. */
  works?: string;
  /** One that goes to a site that sends the Person back (a bank): on an iPhone's home screen it opens this window instead (parts/form/leaves.ts). */
  leaves?: string;
  /** One that hardly ever fails, from a line's own window, which closes at once: the line goes, is ticked or waits (faint), and is as it was when it fails. */
  soon?: "off" | "tick" | "waits";
  /** Another Connector that does it, by its id, and whose page shows then: the way to the airport in Transport. */
  by?: string;
};

/**
 * What a button does: opens a window (`#<id>`), a page of the Connector's own or another site over https; sends
 * something; sends the form it stands in (`submit`, with its own `name` and `value` when it has them, and `anyway` also while
 * something in it is still to fill in); copies words, or
 * with `share` hands them to the device's own share menu where it has one; or, in a chat card, sends the assistant a
 * message as the Person's own (`ask`).
 */
export type Does =
  | { href: string }
  | { send: Send }
  | { submit: true; name?: string; value?: string; anyway?: true }
  | { copy: string; share?: boolean }
  | { ask: string };

/**
 * A control that sends itself as it changes, also when it stands in a form; or without `send` a field of that form, which
 * goes along when it is saved.
 */
type Sends = { send?: Send };

export type Tone = "now" | "good" | "bad";
/** A state, a category's own colour (Bank), or what food is made of. */
export type Colour =
  | "ink"
  | "acc"
  | "good"
  | "bad"
  | "soft2"
  | `c${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`
  | "protein"
  | "carbs"
  | "fat";
export type PickOption = { value: string; label: string };
type FindOption = PickOption & { note?: string; icon?: string; group?: string; far?: boolean };

/** A field's own rules, as the browser knows them. */
type Typed = {
  name: string;
  value?: string;
  type?: "text" | "number" | "date" | "time" | "email";
  inputmode?: "text" | "numeric" | "decimal";
  placeholder?: string;
  required?: boolean;
  min?: string;
  max?: string;
  step?: string;
  maxlength?: number;
};

/** Each part by name, with what it takes. `/admin/parts` shows them and says when to use which. */
export type Pieces = {
  // On the page.
  area: { title?: string; aside?: Inside; open?: boolean; id?: string; children: Inside };
  columns: { kind?: "lead" | "three"; columns: Inside[] };
  rows: { menu?: boolean; children: Inside };
  /** Names a part of a long list, between its rows. */
  heading: { text: string };
  row: {
    title: Inside;
    note?: Inside;
    icon?: string;
    tone?: Tone;
    start?: Inside;
    /** Before the words, and a tap of its own when they open something: a tick. */
    tick?: Inside;
    value?: string;
    unit?: string;
    quiet?: boolean;
    /** Something more before the end, small and grey: words, a meter. A phone has no room for it and leaves it out. */
    beside?: Inside;
    end?: Inside;
    href?: string;
    /** In place of `href`: a tap on the line sends this. In a chat card the line is only words. */
    send?: Send;
    /** In place of `href`: a tap on the line copies this. */
    copy?: string;
    done?: boolean;
    /** Not used now: its name crossed out and what stands before it faint, while what brings it back stays clear. */
    faint?: boolean;
    tight?: boolean;
    /** Files dropped on it go to the window `href` (`#<id>`), which `text` says while they hang over it. */
    drop?: { href: string; text: string };
  };
  "day-line": {
    time: string;
    title: string;
    note?: string;
    icon?: string;
    tone?: Tone;
    state?: "past" | "next";
    end?: Inside;
    href?: string;
  };
  next: { icon: string; tone?: Tone; title: string; note?: string; children?: Inside };
  blank: { icon: string; title: string; note?: string; children?: Inside };
  status: { icon: string; tone?: "good" | "bad"; children: Inside };
  /** `again`: the page is asked for again until it is gone. */
  loading: { rows: number; again?: boolean };
  scroller: { label: string; tiles?: boolean; children: Inside };
  tiles: { across?: number; phone?: number; children: Inside };
  tile: {
    title: string;
    note?: string;
    src?: string;
    icon: string;
    href: string;
    poster?: boolean;
    /** How much of it was watched, 0 to 1. */
    full?: number;
  };
  /** `wide`: over the page's full width, so lower on a laptop. */
  cover: { src?: string; alt: string; icon?: string; tall?: boolean; wide?: boolean; end?: Inside };
  steps: { steps: { title: string; note?: Inside }[]; now?: number };
  quick: { items: { icon: string; label: string; href: string }[] };
  // Words and small things.
  note: { children: Inside };
  figure: { size?: "hero" | "mid"; unit?: string; children: Inside };
  tag: { tone?: Tone | "plan"; children: Inside };
  icon: { icon: string; tone?: Tone };
  "step-number": { n: number; now?: boolean };
  /** `there`: with the mark of what someone has already. */
  photo: { src?: string; icon: string; product?: boolean; there?: boolean };
  person: { name: string };
  dot: { colour: Colour };
  // Numbers.
  stats: { items: { value: string; label: string; href?: string }[] };
  meter: { label: string; value: number; of: number; colour?: Colour };
  /** `full`: how far along, 0 to 1. */
  ring: { full: number; value: string; label: string; colour?: Colour; size?: number };
  /** The time left until a moment (ms since 1970), with `of`, how many seconds it was, in a ring. At its end the phone buzzes and beeps (`quiet`: only buzzes), and the page is asked for again. */
  countdown: { until: number; of?: number; colour?: Colour; size?: number; quiet?: boolean };
  /** A total in its pieces. */
  pieces: { pieces: { amount: number; colour: Colour }[]; value: string; label: string; size?: number };
  split: { pieces: { title: string; amount: number; value: string; colour: Colour; href?: string }[] };
  bars: {
    label: string;
    bars: {
      label: string;
      amount: number;
      value: string;
      colour?: Colour;
      href?: string;
      /** In place of `href`: what a tap sends; a window it is in stays open. */
      send?: Send;
      /** In a chat card, in place of `href`: what a tap says for the Person. */
      ask?: string;
      on?: boolean;
    }[];
    from?: number;
    height?: number;
  };
  line: {
    label: string;
    points: [number, ...number[]];
    marks: { at: number; text: string }[];
    /** How a number reads: "€" before it, " kg" after it. */
    before?: string;
    after?: string;
    ticks?: number[];
    colour?: Colour;
    height?: number;
  };
  // Buttons.
  button: {
    label: string;
    kind?: "main" | "delete" | "delete-all";
    icon?: string;
    opens?: boolean;
    wide?: boolean;
    pill?: boolean;
    disabled?: boolean;
  } & Does;
  words: { label: string } & Does;
  "icon-button": { icon: string; label: string; bare?: boolean; fresh?: boolean; on?: boolean } & Does;
  /** `stick`: in reach at the foot of the screen, for one that ends a list of a few screens. */
  buttons: { stick?: boolean; children: Inside };
  /**
   * With `push` it is a notifications switch: turning it on first asks the browser, which subscribes with `key` (the
   * Connector's VAPID public key) and posts `endpoint`, `p256dh` and `auth` to the action `subscribe`. It hides where
   * the browser can't. A field `endpoint` in `send` makes it this browser's own. `app`: it is told by the App's
   * own worker, which knows only Fitness's rests. With `name` in place of `send` it is a
   * field of the form it stands in: "on" goes along when it is on, nothing when it is off. A switch works at once, so it
   * is drawn as one only in a window that is `live`; in any other form it is a tick.
   */
  switch: { on: boolean; label: string } & (
    | { send: Send; push?: { key: string; subscribe: string; app?: true } }
    | { name: string }
  );
  /** With `name` and `value` in place of `send`, one of a form's: the ticked ones go along. `icon`: a setting, in grey. */
  tick: { on: boolean; label: string; icon?: string } & ({ send: Send } | { name: string; value: string });
  amount: {
    label: string;
    name: string;
    value: number;
    step?: number;
    min?: number;
    max?: number;
    unit?: string;
  } & Sends;
  /** Rows the Person puts in order: `name` is their ids with commas between them, so an id has none itself. */
  order: {
    label: string;
    name: string;
    /** `end`: its one control, before the grip (a switch). */
    items: { id: string; title: string; note?: Inside; icon?: string; start?: Inside; end?: Inside }[];
  } & Sends;
  /** A list they keep: its line finds in it and adds to it (`name`), and a held line moves (`order`: each group's id, then its lines'). */
  "own-list": {
    label: string;
    maxlength?: number;
    order: { label: string; name: string; send: Send };
    groups: { id: string; title: string; lines: { id: string; words: string; row: Inside }[] }[];
  } & { name: string; send: Send };
  code: { label: string; text: string };
  // Forms.
  /** Fields and what sends them. In a window, the window's own `form` does this. */
  form: { send: Send; children: Inside };
  field: {
    label: string;
    hint?: string;
    wrong?: string;
    before?: string;
    unit?: string;
    icon?: string;
    big?: boolean;
  } & Typed &
    Sends;
  "small-field": { label: string; before?: string; unit?: string } & Typed;
  /** `alone`: the one thing in its window, whose title says what it is, so `label` is only read out. */
  "long-field": {
    label: string;
    name: string;
    value?: string;
    placeholder?: string;
    maxlength?: number;
    alone?: boolean;
  };
  /** Suggests as the Person types, from the Connector's `suggest` for `list`; the picked one's value is `<name>Id`. */
  suggest: {
    label: string;
    name: string;
    list: string;
    value?: string;
    valueId?: string;
    placeholder?: string;
    required?: boolean;
    icon?: string;
    /** The one thing in its window, whose title says what it is, so `label` is only read out. */
    alone?: boolean;
    /** The words when nothing matches. */
    none?: string;
    /** The answers stay under the field, each opening its own `href` (Find an exercise). */
    answers?: boolean;
  };
  /** `small`: a button at the end of a row, whose title says what it is. */
  select: { label: string; name: string; options: PickOption[]; on: string; small?: boolean } & Sends;
  search: { label: string; name: string; value?: string } & Sends;
  /** The last line of a list: what is typed goes on it with Enter, and the line is ready for the next one. */
  "add-line": { label: string; name: string; maxlength?: number } & Sends;
  /** One of a long list the page has already, found as they type; a tap sends its value as `name`. `far`: only once searched for. */
  find: { label: string; name: string; none: string; send: Send; options: FindOption[]; children?: Inside };
  /** Two to four choices: links (`to`: each value's address), a field, or in a chat card what each says for the Person (`asks`). */
  choice: { label: string; options: PickOption[]; on: string; wide?: boolean } & (
    | { to: Record<string, string> }
    | { asks: Record<string, string> }
    | ({ name: string } & Sends)
  );
  pick: {
    label: string;
    name: string;
    options: (PickOption & { over?: string; icon?: string })[];
    on: string[];
    many?: boolean;
    across?: number;
  } & Sends;
  /**
   * The first and the last day of something, on months that scroll: drag from one to the other, or tap both. Without
   * `to` it is one day. With an action of its own it sends once both are picked.
   */
  dates: DayRange & Sends;
  /** Sent along unseen. */
  hidden: { name: string; value: string };
  /** Photos of a few pages, taken or chosen one by one and made smaller first; the form's own button sends them. */
  pages: { label: string; name: string };
  /**
   * Photos (`photo`), a bank's CSV files (`csv`, up to 10) or one document (`document`: PDF, Excel, Word or CSV) to pick, or to
   * drop on it. `drag`: a large one on the page itself, for a mouse; a phone leaves it out. `row`: a line among other rows.
   */
  file: {
    label: string;
    name: string;
    /** `ticket`: a PDF or a picture, which is made small enough on the device; a phone can take the photo there too. */
    what: "photo" | "csv" | "document" | "ticket";
    many?: boolean;
    required?: boolean;
    note?: string;
    drag?: boolean;
    row?: boolean;
    /** `photo`: "Take a photo", a button for it under the box on a phone. `ai`: the AI reads it. */
    photo?: string;
    ai?: boolean;
  } & Sends;
};

/** One part with its data. */
export type Piece = { [K in keyof Pieces]: { part: K } & Pieces[K] }[keyof Pieces] | OwnPiece;

/** A window of a page, opened by a link to `#<id>`. */
export type DrawnWindow = {
  id: string;
  title: string;
  note?: string;
  /** Back to the window before it; with an `icon` something else, which stands beside the cross, such as its More ("ellipsis"). */
  back?: { href: string; label: string; icon?: string };
  /** The window is a form: a `submit` button in it, or in its foot, sends all its fields. */
  form?: Send;
  /** Its form is settings: they are all sent as soon as one changes, and the window stays open until its Done. */
  live?: true;
  /**
   * What it says while the AI is busy for it, from its own form or a button that names it (`Send.works`). Without a note
   * it is the name of the file that was sent, if one was.
   */
  working?: { title: string; note?: string };
  children: Inside;
  /** Its buttons. */
  foot?: Inside;
};

/** A Connector's page. */
export type DrawnPage = {
  title: string;
  /** Its name in a few letters when the title is long: in the window behind More ("More in Bills"), and on the way back to a page to read. */
  short?: string;
  note?: string;
  /** The title is somebody's own, and long: it stands under the page's buttons, over the whole width. */
  low?: true;
  /** The page it sits under. */
  back?: { href: string; label: string };
  /** It adds something itself, with a button or a line to type on: the general + is left out, so there is only one. */
  adds?: boolean;
  /** The page's own buttons, two at most. */
  actions?: Inside;
  /**
   * What isn't needed every day: rows in the window behind More. First what there is to see, each with an arrow, then the
   * heading "Set up" and what is set up, without one. With no heading it is all to set up.
   */
  more?: Inside;
  children: Inside;
  windows?: DrawnWindow[];
  /** A page to read, which has its own headline: only the way back stands over it. */
  reads?: true;
  /** Only the page's own button stands at its top, such as Done: it changes the page it came from. */
  alone?: true;
  /** A page for one job (a workout), without the menu. */
  work?: {
    close: { href: string; label: string };
    aside?: Inside;
    /** How far along, 0 to 1. */
    full?: number;
    /** What stays under a thumb; `lead` takes the room there is. */
    foot?: { lead?: Inside; children: Inside };
  };
};

/** A card in the chat: four or five facts and at most two buttons. */
export type DrawnCard = {
  title: string;
  note?: string;
  children: Inside;
  foot?: Inside;
  /** Asks the assistant to show it full screen (the passport's globe). */
  fullscreen?: boolean;
};
