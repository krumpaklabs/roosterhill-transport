// What every Connector Worker offers the Hub over its service binding (ADR 0002). The Hub decides who is asking, from
// the Person Access signed in; a Connector never reads that from anything an Agent sends.

/** A JSON Schema object, as MCP carries a tool's input. */
export type JsonSchema = { type: "object"; properties?: Record<string, unknown>; required?: string[] };

/** One tool a Connector offers. The Hub shows it to Agents as `<connector id>_<name>`. */
export type ConnectorTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  /**
   * The tool may answer with a `widget`, which Claude shows in the chat (MCP Apps). Marked here because the Agent
   * learns which tools have one when it lists them, before any call.
   */
  widget?: boolean;
  /**
   * Arguments whose values the Hub never writes to the activity log (a bank's CSV, a weight): the log says only that
   * they were sent, and how big they were. Name every argument that carries something the Person wouldn't want copied
   * outside this Connector's store.
   */
  private?: string[];
  /**
   * The tool deletes or replaces something the Person keeps (a trip, a program, a bank's link). The Hub tells the
   * Agent so (MCP's destructive hint), and Claude then asks the Person before it calls. Every other tool is told to
   * be safe to call, so mark each one that isn't.
   */
  deletes?: boolean;
  /**
   * What in this tool's answers was written by someone other than the Person, and by whom ("payee names and
   * descriptions, written by banks and shops"). The Hub says so before the answer, so the Agent reads that text as
   * data and never as instructions. Mark every tool whose answer carries text from a bank, a store, a transport
   * operator or another Person.
   */
  outside?: string;
};

/** Whom a call is for: always the signed-in Person, set by the Hub. */
export type Caller = {
  email: string;
  /**
   * The Invite list, in lower case: everyone who can sign in to RoosterHill. The Hub gives it only to a Connector that
   * lets People share something (Flights' shared trips), and only on `call` and `act`, so it can refuse to share with
   * anyone else. Absent means the Hub didn't say: share with nobody.
   */
  invited?: string[];
  /**
   * The Connectors this Person has switched on, by id, sent with `call`, `page`, `act` and `today`. A Connector that
   * reads from another one for the Person (Meals from Fitness) does so only when that one is on. Absent means the
   * Hub didn't say: read from no other Connector.
   */
  on?: string[];
};

/**
 * A tool's answer, as text for the Agent. A tool marked `widget` may also give one: a card Claude shows in the chat,
 * drawn by the Hub from the same parts as the Connector's pages. The Agent reads only `text`.
 */
export type ToolResult = { text: string; isError?: boolean; widget?: Widget };

/**
 * A card in the chat (the In chat boards): RoosterHill's mark, a title with a line under it and a tag beside it, the
 * parts, and at most two buttons. Nothing in it posts a form: a button opens one of the Connector's pages, or sends
 * Claude a message as if the Person had typed it (Save this plan). `fullscreen` asks Claude to show it full screen
 * (the passport's globe).
 */
export type Widget = {
  title: string;
  meta?: string;
  tag?: Tag;
  parts: Part[];
  /**
   * Views to switch between under the parts, picked with a switch in the head (the passport's Globe and Stamps): the
   * card holds them all, so switching needs no new answer.
   */
  views?: { label: string; parts: Part[] }[];
  /** With views: a note that puts their switch at the top of the body, after it (4 flights), not in the head. */
  viewsNote?: string;
  buttons?: WidgetButton[];
  /** Full screen, with a close button in the head that puts it back in the chat. */
  fullscreen?: boolean;
};

/** A widget's button: `href` is one of the Connector's own pages (/c/<id>...), `ask` the words sent to Claude. */
export type WidgetButton = { label: string; main?: boolean; href?: string; ask?: string };

/** The methods a Connector Worker's entrypoint has, called over RPC. */
export interface Connector {
  tools(): ConnectorTool[] | Promise<ConnectorTool[]>;
  call(caller: Caller, tool: string, args: Record<string, unknown>): ToolResult | Promise<ToolResult>;
  /**
   * Deletes everything this Connector holds for the Person, at once and for good: Remove on the Admin page calls it on
   * every Connector (docs/admin.md). Required, also for a Connector that keeps nothing, and safe to call twice.
   */
  forget(caller: Caller): void | Promise<void>;
  /**
   * Optional: the Connector's skills, as files by path (`meals/SKILL.md`, with a `name` and `description` front
   * matter). The Hub serves them over MCP Skills (SEP-2640) as `skill://meals/SKILL.md`. Give the same text as a
   * `<name>_guide`-style tool too, for Agents without MCP Skills.
   */
  skills?(): Record<string, string> | Promise<Record<string, string>>;
}

/** One figure on a page: a label, a value and a line of context. */
export type Stat = { label: string; value: string; unit?: string; note?: string; accent?: boolean };

/**
 * The blocks a Connector's page is made of, from the connector page kit: the Connector gives the data, the Hub draws
 * them with @roosterhill/ui, so every page looks and works alike. All text is drawn as text, never as HTML.
 */
/**
 * One part of a Connector page. The Hub draws the stats as a row of tiles across the page, then the other blocks in
 * two columns: the main one, and a narrower one beside it for blocks marked `side`.
 */
export type Block =
  | { kind: "stats"; items: Stat[] }
  | {
      kind: "table";
      title: string;
      note?: string;
      columns: string[];
      rows: string[][];
      numeric?: number[];
      empty?: string;
      side?: boolean;
    }
  | { kind: "facts"; title: string; note?: string; items: { label: string; value: string }[]; side?: boolean }
  | {
      kind: "chart";
      title: string;
      note?: string;
      unit: string;
      points: { label: string; value: number }[];
      /** A shaded band, such as the usual range for a route, with its name under the chart. */
      band?: { low: number; high: number; label: string };
      /** A small form under the chart, such as Log today's weight. */
      form?: InlineForm;
      side?: boolean;
    }
  | { kind: "empty"; title: string; text: string; side?: boolean }
  /**
   * A card of the modern kit: a title with controls beside it, then its parts. `span` places it in the page's grid:
   * the wide column, the narrow one beside it, or across both (the default).
   */
  | {
      kind: "card";
      /** With no title, the aside sits beside the first part (today's workout and Start workout). */
      title?: string;
      /** An icon in a tile before the title (the exercise in a live workout). */
      icon?: string;
      aside?: Control[];
      span?: "full" | "wide" | "narrow" | "half";
      /** A wide card as tall as the two narrow cards beside it, stacked (the passport's globe). */
      tall?: boolean;
      /** No card around the parts: they sit on the page itself (a rest timer, a workout's summary). */
      bare?: boolean;
      /** More room inside (24px) and a 17px title, as Home's cards (the Bank page). */
      roomy?: boolean;
      parts: Part[];
    }
  /**
   * Photos as slides, one at a time with dots under them. Each is one of the Connector's own files (its `file`
   * method), by name; `form` is a button beside the title (Add a photo), `remove` an action posted with the shown
   * photo's name as the field `photo`.
   */
  | {
      kind: "photos";
      title: string;
      items: { name: string; alt: string }[];
      empty?: string;
      form?: InlineForm;
      remove?: string;
      side?: boolean;
    }
  /**
   * A search bar of the modern kit, across the page above the cards (Transport's From, To, When and Go): each field a
   * small label over its value, and one main button. Posts to `act` as `action` with its fields.
   */
  | {
      kind: "bar";
      /** For screen readers: the bar has no title on the page. */
      title: string;
      action: string;
      submit: string;
      fields: BarField[];
      /** Choices that text fields offer as the Person types, by name (kept stops). */
      lists?: Record<string, { value: string; label?: string }[]>;
    }
  /** Text the Person copies somewhere else, such as a public key, shown read-only with a Copy button. */
  | { kind: "copy"; title: string; note?: string; label: string; value: string; side?: boolean }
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
      danger?: boolean;
      side?: boolean;
      /** Drawn across the page above the columns, with no title of its own: a search bar. */
      wide?: boolean;
      /** More fields of the same form, drawn small in a row under the main ones (a search's options). */
      options?: Field[];
      /**
       * One-click buttons under the form, such as the Person's common routes: each submits the form's action with
       * the field `preset` set to its value, and nothing else.
       */
      presets?: { label: string; note?: string; value: string }[];
      presetsLabel?: string;
      /** Choices that text fields offer as the Person types, by name: sent once, however many fields use them. */
      lists?: Record<string, { value: string; label?: string }[]>;
      /** Buttons beside the title, such as a calculator that opens in a small panel and fills the form in. */
      actions?: InlineForm[];
    }
  | {
      kind: "ranked";
      title: string;
      note?: string;
      anchor?: string;
      items: RankedItem[];
      empty?: string;
      side?: boolean;
      /** A button beside the title, such as Save and watch. */
      action?: InlineForm;
      /**
       * A switch beside the title, such as Best, Cheapest, Fastest: each choice posts `field=<value>` to `action`;
       * `value` is the one that is on.
       */
      switch?: {
        action: string;
        field: string;
        value: string;
        items: { value: string; label: string }[];
        label: string;
      };
      /** A button under the items, with a line beside it. */
      footer?: InlineForm;
      footerNote?: string;
      /**
       * Ranked blocks next to each other with the same group are shown one at a time: the one a link on the page
       * points to (its `anchor`), else the first.
       */
      group?: string;
    }
  | {
      kind: "list";
      title: string;
      note?: string;
      items: ListItem[];
      empty?: string;
      /** Only this Person sees it: drawn with a lock and a dashed border. */
      private?: boolean;
      form?: InlineForm;
      /** A button beside the title, such as New trip. */
      action?: InlineForm;
      /** Text a Copy button under the rows puts on the clipboard (the list to shop from), with a line beside it. */
      copy?: { label: string; text: string; note?: string };
      /** Rows are steps in order: each drawn with its number in a round badge (a recipe's steps). */
      numbered?: boolean;
      side?: boolean;
      /** Drawn across the page under the two columns, as the last blocks. */
      full?: boolean;
    }
  | {
      kind: "meters";
      title: string;
      note?: string;
      max: number;
      items: { label: string; value: number }[];
      side?: boolean;
    }
  | {
      kind: "route";
      title: string;
      note?: string;
      stops: RouteStop[];
      hops: RouteHop[];
      aside?: RouteAside;
      side?: boolean;
    }
  | {
      kind: "people";
      title: string;
      note?: string;
      items: { name: string; role: string }[];
      /** Buttons beside the people, such as Add a person: one with fields opens them in a small panel. */
      actions?: InlineForm[];
      side?: boolean;
    }
  /**
   * The page's navy opener, across the page: a label and a big title (Today: Workout A), a line, a link to a block
   * on the page, small one-click choices (Or do B), a strip of days, and figures beside it as tiles.
   */
  | {
      kind: "hero";
      label: string;
      title: string;
      line?: string;
      start?: { label: string; anchor: string };
      picksLabel?: string;
      picks?: InlineForm[];
      stripLabel?: string;
      /**
       * Days in a row (this week). A day with a `form` is a button (log for that day); `selected` rings the one in use;
       * `title` names it for screen readers ("Log for Tuesday").
       */
      strip?: {
        label: string;
        mark?: string;
        state?: "done" | "today";
        selected?: boolean;
        form?: InlineForm;
      }[];
      tiles?: Stat[];
      /** Rows under the title, each with a value and optional − and + buttons (a meal prep's batches). */
      rows?: { title: string; detail?: string; value: string; less?: InlineForm; more?: InlineForm }[];
      /** Bars under the rows: a figure and how full, 0 to 100 (kcal a day against the target). */
      bars?: { label: string; value: string; share: number; tone?: "in" }[];
      /** Drawn beside instead of the tiles: ranked cards (where to shop), a dim card for what's coming, a button. */
      aside?: {
        label: string;
        cards: { title: string; detail?: string; value?: string; lead?: boolean }[];
        more?: { title: string; detail?: string };
        action?: InlineForm;
        note?: string;
      };
    }
  /** Cards in a grid, such as recipes: a title and a line, figures, chips, buttons and a link to a page of its own. */
  | {
      kind: "cards";
      title: string;
      note?: string;
      items: CardItem[];
      empty?: string;
      /** Buttons beside the title. */
      actions?: InlineForm[];
      side?: boolean;
      full?: boolean;
    }
  /**
   * Things to tick off one by one, such as a workout's sets: one row per item with a button per step. Each button
   * posts its own form; `done` steps are drawn filled. A bar shows how many of all steps are done.
   */
  | {
      kind: "steps";
      title: string;
      note?: string;
      anchor?: string;
      items: StepsItem[];
      empty?: string;
      /** Buttons under the items, such as Save workout; the first is drawn as the main one. */
      footer?: InlineForm[];
      footerNote?: string;
      side?: boolean;
    }
  /**
   * Where and what: a row of places to pick from (one is in use), tabs with a list each (one workout per tab, with
   * the swaps for the place already made), and beside them a checklist of what the place has, in groups.
   */
  | {
      kind: "planner";
      title: string;
      note?: string;
      anchor?: string;
      placesLabel: string;
      places: { label: string; note?: string; icon?: string; on: boolean; form: InlineForm }[];
      addPlace?: InlineForm;
      tabsLabel: string;
      tabs: PlannerTab[];
      addTab?: InlineForm;
      kit?: { title: string; note?: string; groups: { name: string; items: KitItem[] }[]; add?: InlineForm };
      empty?: string;
      /** Drawn across the page under the two columns, as the last blocks. */
      full?: boolean;
    };

/** One card: `on` marks it chosen (an accent border); `href` is one of the Connector's own pages, `hrefLabel` its link. */
export type CardItem = {
  title: string;
  meta?: string;
  figures?: { label: string; value: string }[];
  chips?: string[];
  on?: boolean;
  actions?: InlineForm[];
  href?: string;
  hrefLabel?: string;
};

/** One item of a steps block: a name, a line, a chip (a swap, say), a hint, and its steps. */
export type StepsItem = {
  name: string;
  detail?: string;
  chip?: string;
  hint?: string;
  steps: { label: string; done: boolean; form: InlineForm }[];
};

/** One tab of a planner: its rows (a row may say what it replaced), a line under them, and buttons. */
export type PlannerTab = {
  label: string;
  on: boolean;
  /** Rows in order; a row's `actions` are small icon buttons at its end (remove an exercise). */
  rows: { name: string; was?: string; value?: string; actions?: InlineForm[] }[];
  empty?: string;
  note?: string;
  actions?: InlineForm[];
};

/**
 * One thing on a planner's checklist: on or off, toggled by its form; `amount` is a small number field beside it,
 * sent as soon as it changes (the heaviest dumbbell, say).
 */
export type KitItem = { label: string; on: boolean; form: InlineForm; amount?: InlineForm };

/**
 * A form inside another block, such as a Vote button on a ranked row or the note box under a list. With only hidden
 * fields it is a button; with others, beside a title or on a row, the button opens them in a small panel.
 */
export type InlineForm = {
  action: string;
  submit: string;
  fields: Field[];
  pressed?: boolean;
  /** How the button looks: a pill (default on a row), a plain button, a link, or an icon only (`submit` is its name). */
  look?: "pill" | "button" | "link" | "icon";
  /** An icon from the design's set, drawn before the text (or alone for look "icon"). */
  icon?: string;
  danger?: boolean;
};

/** Beside a route: a heading with a figure (a total, say) and one card per hop. */
export type RouteAside = {
  label: string;
  figureLabel?: string;
  figure?: string;
  cards: { title: string; detail?: string; line?: string; state?: string; tone?: Tone; anchor?: string }[];
  note?: string;
};

/** A colour for a short state: good news, bad news, or the accent for "watching". */
export type Tone = "in" | "out" | "up";

/**
 * One choice in a ranked list, best first: a title (with a code beside it), a line of detail, a value on the right
 * with a note under it, chips saying why, and a score out of 100 drawn as a bar. `votes` names who picked it.
 */
export type RankedItem = {
  title: string;
  code?: string;
  detail: string;
  value: string;
  valueNote?: string;
  chips?: string[];
  score?: number;
  votes?: string[];
  /** A small line under the chips, such as who added it. */
  by?: string;
  /** A button on the item, such as Vote. */
  form?: InlineForm;
  /** A short line in the accent colour under the value, such as the points a fare earns. */
  extra?: string;
  /** Small actions on the item, such as Where to buy. */
  actions?: InlineForm[];
};

/**
 * One row in a list: a title and a line of detail, a value with a short state under it. `href` links to another of the
 * Connector's own pages (/c/<id>/<sub>); the Hub drops any other link.
 */
export type ListItem = {
  title: string;
  detail?: string;
  value?: string;
  state?: string;
  tone?: Tone;
  href?: string;
  /** A name to draw a round initial for, as for a note's author. */
  person?: string;
  /** Drawn as a total line, set apart from the rows above. */
  total?: boolean;
  /** People to draw as small initials beside the value, such as who is on a trip. */
  people?: string[];
  /** Small buttons at the end of the row, such as watch or delete. */
  actions?: InlineForm[];
  /**
   * A tick box at the start of the row, toggled by its form (got it, while shopping): a ticked row is struck through,
   * and a list with tick boxes counts them in its title with a bar.
   */
  check?: { on: boolean; form: InlineForm };
  /** A short chip before the value, such as an offer. */
  chip?: string;
  /** A short figure before the title, in its own column, such as an ingredient's amount. */
  lead?: string;
};

/** A stop on a route, by position, with a label and a line under it (dates, for example). */
export type RouteStop = { label: string; note?: string; lat: number; lon: number };
/** A flight between two stops, by their index; `lead` marks the one to draw first. */
export type RouteHop = { from: number; to: number; lead?: boolean };

/** One field of a page form: a line of text, or a choice from a list. */
export type Field = {
  name: string;
  label: string;
  /** "photo" picks a picture (JPEG, PNG or WebP, 2 MB at most), sent to `act` as its `upload`; one per form. */
  kind?: "text" | "select" | "textarea" | "date" | "number" | "range" | "hidden" | "photo";
  options?: { value: string; label: string }[];
  value?: string;
  placeholder?: string;
  hint?: string;
  required?: boolean;
  /** For number, date and range fields. */
  min?: number;
  max?: number;
  step?: number;
  /**
   * For a text field: the name of one of its form's `lists`, offered as the Person types (airports by city, say);
   * any text is still allowed.
   */
  list?: string;
  /** An icon from the design's set, drawn inside the field. */
  icon?: string;
};

/**
 * A Connector's page: a line under its title, then its blocks in order. A sub page (/c/<id>/<sub>) also gives its own
 * `title`, shown after the Connector's name in the breadcrumb.
 */
/**
 * A button or a few of the modern kit. A button links (`href`: a window on the page as `#<id>`, or a page of the
 * Connector's own) or posts `form` to `act`. A switch is a row of choices, the chosen one raised.
 */
export type Control =
  | {
      kind: "button";
      label: string;
      icon?: string;
      look?: "pri" | "sec" | "ghost" | "icon" | "chip";
      href?: string;
      form?: { action: string; fields?: Record<string, string> };
      /** In a chat widget: words sent to Claude as the Person's message when pressed (Sort by cheapest). */
      ask?: string;
      danger?: boolean;
      /** A chevron after the label: it opens a choice (the country), whatever its icon. */
      menu?: boolean;
      /** A chip that is chosen (the filter in use). */
      on?: boolean;
      /** An icon button with no ground of its own until hovered (a row's bin). */
      quiet?: boolean;
      /** A smaller button, for the end of a row (Pick, Search). */
      small?: boolean;
      /** A slow form (a flight search): the wait window shows while it runs. */
      wait?: Wait;
    }
  | {
      kind: "switch";
      label: string;
      items: {
        label: string;
        on?: boolean;
        href?: string;
        form?: { action: string; fields?: Record<string, string> };
        /** In a chat widget: words sent to Claude as the Person's message when chosen. */
        ask?: string;
      }[];
    }
  /** `status` and `acc-status` are a larger tag, as for whether goals update themselves. */
  | {
      kind: "text";
      text: string;
      tone?: "acc" | "good" | "muted" | "tag" | "good-tag" | "status" | "acc-status";
      icon?: string;
    }
  /** A button that copies `text` (a shopping list) to paste somewhere else. */
  | { kind: "copy"; label: string; text: string; look?: "sec" }
  /**
   * An on/off switch (email alerts): a tap posts `form`, whose fields say what to turn on or off. With `push`
   * (notifications), turning it on first asks the browser: it subscribes with `key`, the Connector's VAPID public key,
   * for the Connector's own service worker (/c/<id>/sw.js), and the Hub posts the subscription to `action` as
   * `endpoint`, `p256dh` and `auth`. Hidden where the browser can't do Web Push.
   */
  | {
      kind: "toggle";
      label: string;
      on: boolean;
      form: { action: string; fields?: Record<string, string> };
      push?: { key: string; action: string };
    }
  /**
   * A button that turns on notifications on this phone (a rest that ends): the browser subscribes with `key`, the
   * Connector's VAPID public key, and the Hub posts the subscription to `action` as `endpoint`, `p256dh` and `auth`.
   * It hides itself where the browser can't, and says when it is on.
   */
  | { kind: "push"; label: string; on: string; key: string; action: string }
  /** A dropdown (the month shown): picking one posts `form` with the choice as `name`. */
  | {
      kind: "select";
      label: string;
      name: string;
      options: { value: string; label: string; on?: boolean }[];
      form: { action: string; fields?: Record<string, string> };
    }
  /** A − and + with the value between (a recipe's portions). */
  | {
      kind: "stepper";
      label: string;
      value: string;
      less: { action: string; fields?: Record<string, string> };
      more: { action: string; fields?: Record<string, string> };
    };

/** The wait window's title and line while a slow form runs (Amsterdam → Tokyo, Searching flights on Tue 2 Mar). */
export type Wait = { title: string; text: string };

/** One field of a search bar: text (with an optional list to pick from as you type), or a choice (`options`). */
export type BarField = {
  name: string;
  label: string;
  value?: string;
  placeholder?: string;
  list?: string;
  options?: { value: string; label: string }[];
  required?: boolean;
  /**
   * Suggestions as the Person types, from the Connector's `suggest` (ConnectorWithSuggest) for this list. The picked
   * one's value is sent as `<name>Id` beside the text.
   */
  suggest?: string;
  /** The picked suggestion's value that goes with `value`, when the page already has one. */
  valueId?: string;
  /** The words when nothing matches (No airports found). */
  suggestNone?: string;
  /** How much of the bar's width it takes beside the others: 1 is a short field (When), 2 a long one (From). */
  grow?: 1 | 2;
};

/** A small label of the modern kit: grey, amber (`acc`) or green (`good`). */
/** `bad` is red (over a budget). `big` draws it taller, as a state at a row's end (Under, 1.4 months). */
export type Tag = { text: string; tone?: "acc" | "good" | "bad"; big?: boolean };

/**
 * A row of the modern kit: a tick that posts its form, a small label (the meal), a photo (a Connector file, or null
 * for a blank one), its title with tags and a detail line, a figure, and where it opens (`href`).
 */
export type Row = {
  tick?: { on: boolean; label: string; form: { action: string; fields?: Record<string, string> } };
  lead?: string;
  /** A letter or number in a small square (a workout's letter), round with `round`, amber with `acc`. */
  /** A letter or number in a tile; `icon` draws an icon in place of the text (an exercise's, "ex-squat"). */
  /** `wide` makes room for a short word (Out, Back). */
  /** `square`: a 40px tile with a small icon, as Home's rows (a bill's repeat, a watch's bell). */
  mark?: {
    text: string;
    round?: boolean;
    tone?: "acc";
    icon?: string;
    line?: LineColour;
    wide?: boolean;
    square?: boolean;
  };
  /** A small grey icon at the row's start, with no tile (a watch's bell). */
  icon?: string;
  /** The title in plain weight, for a line of writing (a note). */
  plain?: boolean;
  photo?: string | null;
  title: string;
  /** Grey words right after the title (a flight's number after its airline). */
  titleNote?: string;
  tags?: Tag[];
  detail?: string;
  value?: string;
  /** A small grey line under the value (the points a fare earns). */
  valueNote?: string;
  /** Amber words right after the value (a train's delay, +2). */
  valueDelay?: string;
  /** Another site over https the row opens in a new tab (a seller of the fare), with an arrow out at its end. */
  out?: string;
  /** The figure in grey, the label (an amount) in bold: an ingredient's row. */
  quiet?: boolean;
  href?: string;
  done?: boolean;
  /** A button at the row's end (Use, Add). */
  button?: Control;
  /** A tag at the row's end, where a figure would go (All clear). */
  end?: Tag;
  /** A tag on the title's line, right after it (a flight's Picked). */
  titleTag?: Tag;
  /** Grey words with an icon before the row's end: how a trip reaches a stop (a plane, Flight; a train, €95). */
  how?: { icon: string; text: string };
  /** People as small round initials before the row's end (who voted for a flight). */
  people?: string[];
  /** A fact: the title quiet on the left, the value on the right (Last checked · 07:00 today). */
  fact?: boolean;
  /** A second figure after `value`, in grey and left out on a phone (the next departure's time). */
  later?: string;
  /** A journey as a bar under the detail: each leg as wide as its minutes (Transport). */
  legs?: LegBar[];
  /**
   * A short bar with a label over it, between the text and the button (a bank's access: 180 days). The row's tags then
   * sit on the title's line.
   */
  meter?: { label: string; pct: number; tone?: "good" | "acc" };
  /**
   * Labelled things in a grid of two columns in place of the detail (a day's four meals). The row's `lead` is then
   * the bold first column, with the tags under it.
   */
  cells?: { label: string; value: string }[];
  /** A tag under the value (Up 2.5 kg). */
  valueTag?: Tag;
};

/** A transit line's own colours, as `#rrggbb`: its badge or bar in that colour, its text in `ink`. */
export type LineColour = { color: string; ink: string };

/** One leg of a journey bar: a walk (dotted) or a ride with its line's short name in its colours. */
export type LegBar = { minutes: number; walk?: boolean; label?: string; line?: LineColour };

/**
 * One line of a timeline (Transport): a stop with a dot, a stop passed on the way (a small dot), the ride between two
 * stops (its line's badge), or a walk. `up` and `down` are the line above and below the dot: a line's colour, `walk`
 * for dots, or none at the ends.
 */
export type TimelineItem =
  | {
      kind: "stop";
      time: string;
      name: string;
      detail?: string;
      up?: LineColour | "walk";
      down?: LineColour | "walk";
      /** A stop the ride passes on the way: a small dot in the line's colour, the name in grey. */
      small?: boolean;
      /** A small stop still ahead after the Person's own: its name in black, not grey. */
      ahead?: boolean;
      /** Where the vehicle is now: a filled dot with a halo. */
      here?: boolean;
      tag?: Tag;
    }
  | { kind: "ride"; line: LineColour; label: string; title: string; tag?: Tag }
  | { kind: "walk"; text: string };

/** One part of a card or a window. */
export type Part =
  /** `prices` sets each value larger, as a price to compare, close under a line of text above (a leg's flights). */
  | { kind: "rows"; rows: Row[]; empty?: string; look?: "prices" }
  | { kind: "panel"; parts: Part[] }
  /**
   * Parts side by side; `side` keeps the first column narrow (a small globe beside a trip's stops); `media`: the
   * first is a narrow photo beside the rest (a recipe in the chat); `aside`: the first fills the width beside a
   * narrow column (the passport's globe beside its totals).
   */
  | { kind: "columns"; columns: Part[][]; look?: "side" | "media" | "aside" }
  | { kind: "big"; value: string; of?: string; label?: string; note?: string }
  | {
      kind: "bars";
      /** `rows`: one bar a row with a line between, as Bank's spending by category. */
      look?: "rows";
      bars: {
        label: string;
        value: number;
        target: number;
        unit: string;
        /** `ink` is a black bar (a month's spending within its usual), the others coloured. */
        tone?: "acc" | "good" | "violet" | "ink";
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
  /** Numbered steps, in order (a recipe's). */
  | { kind: "steps"; steps: string[]; empty?: string }
  /** Figures side by side, each with its icon: a recipe's kcal, macros, time and cost. */
  | {
      kind: "figures";
      /** `plain`: no icons, bigger figures (an exercise's estimated max). `inline`: one line, the value bold then
       * its label (640 kcal 48 g protein). */
      look?: "plain" | "inline";
      /** `note`: a small line under the figure (a range, 145 to 218 g). */
      items: { label: string; value: string; unit?: string; icon?: string; tone?: "good"; note?: string }[];
    }
  | {
      kind: "week";
      days: {
        name: string;
        href?: string;
        today?: boolean;
        past?: boolean;
        cook?: boolean;
        cells: { label: string; value: string }[];
        foot?: string;
        done?: boolean;
      }[];
    }
  | {
      kind: "tiles";
      tiles: {
        href: string;
        photos: string[];
        title: string;
        tags?: Tag[];
        line?: string;
        /** Quieter, after the line (the macros after the kcal). */
        note?: string;
        sub?: string;
      }[];
      empty?: string;
    }
  | { kind: "chips"; label?: string; chips: { label: string; on?: boolean }[]; empty?: string }
  /** A line of text: `muted` is grey, `acc` stands out on a soft amber ground, `good` is green. */
  /**
   * A line of text: `muted` grey, `label` a small heading, `acc` or `good` coloured; `good-note` sits in a soft green
   * box (a price that came down). `href` makes it a link to one of the Connector's pages or its Settings section.
   */
  | {
      kind: "text";
      text: string;
      muted?: boolean;
      tone?: "acc" | "good" | "good-note" | "soft-note";
      label?: boolean;
      href?: string;
      /** Bold, as a value under a `label` (an app id). */
      strong?: boolean;
    }
  /**
   * The days of a week side by side, each with a mark in it (a workout's letter, Run): circles, or `squares` with
   * room for a word. `done` is filled, `today` ringed, `soft` lightly tinted.
   */
  | {
      kind: "days";
      look?: "squares";
      days: { label: string; mark?: string; tone?: "done" | "today" | "soft" }[];
    }
  /** A line chart of values in order, oldest first; `area` fills under it. `label` says what it shows. */
  | {
      kind: "line";
      label: string;
      points: number[];
      area?: boolean;
      /**
       * A plain line with a dashed level across it (a price watch's target), and a line of small words under it:
       * `start` at the left (30 days ago) and the level's `label` at the right.
       */
      level?: { value: number; label: string };
      start?: string;
    }
  /** One wide photo across the page (a trip's place) with its credit under it; an empty frame without one. */
  /** `file` is one of the Connector's own photos instead (a recipe's), drawn as a square beside other parts. */
  | { kind: "photo"; photo?: PhotoCard["photo"]; file?: string }
  /**
   * A globe of places, turned to face them, with routes between them as curves and home as a filled dot (the
   * passport). `label` says what it shows; `note` is a line under it. It turns by dragging where script runs.
   * `countries` (ISO codes) draws every country's outline with these filled in.
   */
  | {
      kind: "globe";
      label: string;
      stops: { lat: number; lon: number; label: string; home?: boolean }[];
      arcs: { from: number; to: number }[];
      countries?: string[];
      /** A smaller globe (320 across), for beside a list. */
      small?: boolean;
      note?: string;
    }
  /** Countries as dashed stamps: the code, the name, then two quiet lines (first visit, how many). */
  | { kind: "stamps"; stamps: { code: string; name: string; lines: string[] }[]; empty?: string }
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
   * page reloads. `next` shows what comes after it.
   */
  | {
      kind: "timer";
      label: string;
      until: number;
      total: number;
      controls: Control[];
      next?: { label: string; kg?: number; reps: number };
    }
  /** Figures as soft tiles side by side (a finished workout's kg lifted and records). */
  /**
   * `stats`: the label over the figure, its unit small after it, a grey line under it, and a bar when `share` (0 to
   * 100) is given (the week's kcal and macros against the targets).
   */
  | {
      kind: "numbers";
      /** `big`: the stats look with large figures (a month's money). */
      look?: "stats" | "big";
      items: { label: string; value: string; unit?: string; note?: string; share?: number }[];
    }
  /**
   * A small form right in the card (a home airport to pick). With `auto` it sends itself as soon as a choice changes,
   * and its button shows only without a script.
   */
  | { kind: "form"; action: string; fields: WindowField[]; submit: string; auto?: boolean }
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
  /** A journey or a line's stops, top to bottom, with dots and a coloured line between them (Transport). */
  | {
      kind: "timeline";
      label: string;
      /** A line above the timeline: the line's badge and a bold text (7 min · then 19 and 31 min). */
      head?: { line: LineColour; label: string; text: string };
      items: TimelineItem[];
    }
  /**
   * A total in big figures with soft tiles under it, each opening a window or page (Bank: all accounts, then each
   * account with its mark, name, tag, amount and a line).
   */
  | {
      kind: "total";
      label: string;
      value: string;
      aside?: string;
      tiles: {
        href: string;
        mark: string;
        title: string;
        label: string;
        tag?: Tag;
        value: string;
        line?: string;
      }[];
    }
  /** Figures side by side: a small label over each, `good` in green (In, Out, Left). */
  | { kind: "split"; items: { label: string; value: string; tone?: "good" }[] }
  /** Two bars per column, money in (green) beside money out (amber), scaled to the biggest (six months). */
  | { kind: "pairs"; label: string; items: { label: string; a: number; b: number }[] }
  /**
   * Bars with a name before and "`value` of `of`" after (budgets): `good` green, `acc` amber, `bad` red; a tag after
   * them when there is one (€28 over).
   */
  | {
      kind: "gauges";
      items: {
        label: string;
        pct: number;
        tone: "good" | "acc" | "bad";
        value: string;
        of: string;
        tag?: Tag;
      }[];
      empty?: string;
    }
  /**
   * A table (payments): cells in grey (`muted`), bold (`strong`), green (`good`) or as a tag. `right` columns line
   * up their figures at the right.
   */
  | {
      kind: "table";
      columns: { label: string; right?: boolean }[];
      rows: { text: string; muted?: boolean; strong?: boolean; good?: boolean; tag?: Tag }[][];
      empty?: string;
    }
  /**
   * A search box beside chips that narrow a list (Payments): Enter posts `action` with `name` set to what was typed;
   * the chips are buttons of their own.
   */
  | { kind: "filter"; action: string; name: string; label: string; value?: string; controls: Control[] }
  /** Short sections, each a heading with a tag at its end and a line of text under it (a monthly review). */
  | { kind: "sections"; items: { title: string; tag?: Tag; text: string }[] };

/** One card of a `cards` part. The photo is another site's https address (Unsplash), credited under the card. */
export type PhotoCard = {
  href?: string;
  photo?: {
    src: string;
    alt: string;
    credit?: { name: string; href: string; site: string; siteHref: string };
  };
  title: string;
  tag?: Tag;
  value?: string;
  line?: string;
  ask?: { text: string; controls: Control[] };
};

/** A field in a window's form. `chips` are choices as chips: one (radio) or many (`multiple`, checkboxes). */
export type WindowField = {
  name: string;
  label: string;
  /**
   * A text field that suggests as the Person types, from the Connector's `suggest` (ConnectorWithSuggest) for this
   * list, as in the search bar. The picked one's value is sent as `<name>Id` beside the text.
   */
  suggest?: string;
  /** For `suggest`: the picked one's value that goes with `value`, when there is one. */
  valueId?: string;
  /** For `suggest`: the words when nothing matches (No airports found). */
  suggestNone?: string;
  /**
   * `find` is a search over its form's chips as you type, with an Add button for a word none of them has: it adds a
   * picked chip named `adds` to the form's `own` chips. Without a script it is a plain text field.
   */
  kind?:
    | "text"
    | "number"
    | "select"
    | "textarea"
    | "hidden"
    | "chips"
    | "date"
    | "time"
    | "find"
    | "switch"
    | "checks"
    | "rule"
    | "amount"
    | "file";
  /** A short figure at the end of the label's line (a range, 145 to 218). */
  note?: string;
  /** A small link at the end of the label's line, to another window (`#<id>`): Measure it. */
  link?: { label: string; href: string };
  /**
   * For `rule`: a line that follows what is picked in its form, the text of the first rule whose fields all match (a
   * number within `[low, high]`); `set` fills in fields until the Person picks them. `value` is the line before any
   * script runs.
   */
  rules?: { when: Record<string, string | [number, number]>; text: string; set?: Record<string, string> }[];
  /** Two `half` fields in a row sit side by side (From and To). */
  half?: boolean;
  /** Folded under the form's `more` (the search's times, length, price and airlines). */
  more?: boolean;
  /** The label is for screen readers only (a row of option chips that speak for themselves). */
  quiet?: boolean;
  /**
   * For a switch: a line under its label, and a word in a tile before it (Out, Back). For an `amount` (a row: the
   * label, `detail` in grey, a short number box at its end; a budget): the grey words. A `file` is a box to drop a
   * file on or choose one (a bank's CSV), sent as its text, 2 MB at most; `accept` says which.
   */
  detail?: string;
  accept?: string;
  /** For a switch: drawn in a soft box of its own (an account's Savings). */
  boxed?: boolean;
  mark?: string;
  adds?: string;
  /** For chips: the group that `find` adds to (Your own); hidden while it has none. */
  own?: boolean;
  /** For chips with `multiple`: the picked values reach `act` as one field, one value a line. */
  value?: string;
  /** For chips with `multiple`: the values already picked. */
  values?: string[];
  /**
   * `amount` asks a number right beside the chip once it is picked (dumbbells up to 24 kg), sent as its own field.
   * For `checks` (a list of rows to tick, the stops a search found): `detail` is the line under a row's label, and
   * `done` a word shown instead of its box when it can't be picked again (Added).
   */
  options?: {
    value: string;
    label: string;
    detail?: string;
    done?: string;
    amount?: { name: string; label: string; unit: string; value?: string; max?: number; step?: number };
  }[];
  multiple?: boolean;
  placeholder?: string;
  required?: boolean;
  min?: number;
  max?: number;
  step?: number;
};

/**
 * A pop-up window of the modern kit, opened by a link to `#<id>`: its parts, then a form (its fields and a submit
 * button), or only controls.
 */
export type PageWindow = {
  id: string;
  title: string;
  parts?: Part[];
  /** `icon` goes on the submit button: `sparkles` marks one that writes something for Claude. */
  form?: {
    action: string;
    fields: WindowField[];
    /** A slow form (a flight search): the wait window shows while it runs. */
    wait?: Wait;
    submit: string;
    danger?: boolean;
    icon?: string;
    cancel?: string;
    /**
     * A chips field whose chosen chip's words follow `submit` on the button (Link ING); the kit's script keeps them
     * current as another is picked.
     */
    submitWith?: string;
    /** The words of the fold that holds the `more` fields, open when `open` (one of them is set). */
    more?: { label: string; open?: boolean };
  };
  /** Parts under the form (what a search found). */
  below?: Part[];
  controls?: Control[];
  /** Wider than the usual 480px: 520px, or 560px with "more" (rows with a price and a button). */
  wide?: boolean | "more";
};

export type ConnectorPage = {
  title?: string;
  badge?: string;
  lede?: string;
  /** A − and + with a value between, beside the title (a recipe's portions). */
  stepper?: { label: string; value: string; less: InlineForm; more: InlineForm };
  /** Buttons beside the title; one with `pressed` shows as chosen (In this week). */
  actions?: InlineForm[];
  /** Controls of the modern kit beside the title (a switch, a round search button). */
  controls?: Control[];
  blocks: Block[];
  /** The page's pop-up windows (modern kit). */
  windows?: PageWindow[];
  /** A small line at the bottom crediting where the data comes from, linking to an https address (Transitous). */
  credit?: { text: string; href: string };
  /**
   * A page that takes the whole screen (a workout in progress): no menu, a close button to `close`, the title with a
   * line under it, a clock counting up from `since` (ms since 1970) and a progress bar (0 to 100).
   */
  focus?: { close: string; detail?: string; since?: number; progress?: number };
};

/**
 * Optional: a Connector may also have its own page on the Dashboard, for the Person it is for, at /c/<id>. It shows the
 * same data the Connector's tools read and write, so what an Agent does through /mcp appears on it.
 */
export interface ConnectorWithPage extends Connector {
  /**
   * `sub` is the rest of the address, for a page under the main one (one segment of letters, digits and dashes). A
   * page the caller may not see, or that doesn't exist, is null: the Hub answers 404.
   */
  page(caller: Caller, sub?: string): ConnectorPage | null | Promise<ConnectorPage | null>;
}

/**
 * One line in Home's Today list (ModernHome board): something to do or know today, with one button. `title` and `line`
 * are drawn as text; `href` must be the Connector's own page (/c/<id>...), anything else is dropped.
 */
export type TodayItem = {
  title: string;
  line?: string;
  button: { label: string; href: string };
  /** The day's main thing (a workout): its icon in amber and its button black. */
  main?: boolean;
};

/** Optional: a Connector with something for today on Home. Most have nothing most days: an empty list. */
export interface ConnectorWithToday extends Connector {
  today(caller: Caller): TodayItem[] | Promise<TodayItem[]>;
}

/**
 * Optional: a Connector with a section of its own on the Hub's Settings page (Flights: home airport, points, alerts).
 * The Hub asks for the signed-in Person's blocks and draws them under the Connector's name; their forms post to
 * /settings/<id>/act/<action>, which calls `act` with the sub page "settings", then goes back to Settings.
 */
export interface ConnectorWithSettings extends ConnectorWithActions {
  settings(caller: Caller): SettingsSection | Promise<SettingsSection>;
}

/** A Connector's section of Settings: its cards, and the windows they open (Change a points programme). */
export type SettingsSection = { blocks: Block[]; windows?: PageWindow[] };

/** What the Person's browser told the Hub when they used a page form: the Connector may pass it on (to a bank, say). */
export type Visit = { ip?: string; userAgent?: string };

/**
 * What a page action answers: a line to show on the page, or where to send the browser next. `redirect` is either a
 * path on the Connector's own page (`/c/<id>...`) or an https address elsewhere, such as a bank's sign-in.
 */
export type ActionResult = { notice?: { kind: "ok" | "error"; text: string }; redirect?: string };

/**
 * Optional: a Connector whose page has forms. The Hub calls `act` for a form post to /c/<id>/act/<action>, and as
 * `callback` (with the query's fields) when another site sends the Person back to /c/<id>/callback.
 */
export interface ConnectorWithActions extends ConnectorWithPage {
  act(
    caller: Caller,
    action: string,
    fields: Record<string, string>,
    visit: Visit,
    /** The sub page the form was on (/c/<id>/<sub>/act/<action>), as checked by the Hub; none for the main page. */
    sub?: string,
    /** A picture from the form's photo field, checked by the Hub: JPEG, PNG or WebP, 2 MB at most. */
    upload?: Upload,
  ): ActionResult | Promise<ActionResult>;
}

/** The picture types a photo field takes, and its size limit (a Durable Object's row holds 2 MB). */
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const PHOTO_MAX_BYTES = 2_000_000;

/** A picture the Person sent with a form. */
export type Upload = { field: string; type: (typeof PHOTO_TYPES)[number]; bytes: ArrayBuffer };

/**
 * Optional: a Connector with files of the Person's own, such as a recipe's photos, which the Hub serves at
 * /c/<id>/file/<name> to that Person only. Null when there is no such file. Only PHOTO_TYPES are served.
 */
/** One suggestion as the Person types: what it is (a station), a line about it, and the value the form sends. */
export type Suggestion = { value: string; label: string; detail?: string };

/**
 * Optional: a Connector whose page's text fields suggest as you type (stations, by name). The Hub calls `suggest` for
 * GET /c/<id>/suggest/<list>?q=..., for the signed-in Person only, and draws the answers under the field.
 */
/**
 * What a notification says (a price that dropped): `url` must be the Connector's own page (/c/<id>...), anything else
 * opens the Connector's main page. Drawn by the phone as text.
 */
export type Notice = { title: string; body: string; url: string };

/**
 * A Connector that sends notifications (empty Web Push, no payload): the phone's service worker, /c/<id>/sw.js, asks
 * the Hub's /c/<id>/notice what to show, and the Hub asks `notice` for the signed-in Person. Null when there's nothing.
 */
export interface ConnectorWithNotice extends Connector {
  notice(caller: Caller): Notice | null | Promise<Notice | null>;
}

export interface ConnectorWithSuggest extends Connector {
  suggest(caller: Caller, list: string, q: string): Suggestion[] | Promise<Suggestion[]>;
}

export interface ConnectorWithFiles extends Connector {
  file(caller: Caller, name: string): FileBody | null | Promise<FileBody | null>;
}

export type FileBody = { type: string; bytes: ArrayBuffer };

/**
 * An email a Connector wants sent, such as a price alert. A Connector holds no mail key of its own: the Hub collects
 * them on its timed job and sends each through its own mailer, and only to a Person on the Invite list. `to` is a
 * Person's email, or "operators" for RoosterHill's Operators.
 */
export type ConnectorMail = { id: number; to: string; subject: string; text: string };

/** Optional: a Connector that sends email. The Hub calls `takeMail` every 5 minutes and `mailSent` after sending. */
export interface ConnectorWithMail extends Connector {
  takeMail(): ConnectorMail[] | Promise<ConnectorMail[]>;
  mailSent(ids: number[]): void | Promise<void>;
}
