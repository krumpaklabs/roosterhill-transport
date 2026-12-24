// What every Connector Worker offers the Hub over its service binding (ADR 0002). The Hub decides who is asking, from
// the Person Access signed in; a Connector never reads that from anything an Agent sends.

import type { Preview } from "./ask";
import type { Glance, NewCard, NewPage } from "./look";
import type { Guarded, MayLines } from "./may";
import type { Block, ConnectorPage, Part, Tag } from "./page";
import type { MapSpot, MapStop } from "./transit";
import type { PageWindow } from "./window";

/** A JSON Schema object, as MCP carries a tool's input. */
export type JsonSchema = { type: "object"; properties?: Record<string, unknown>; required?: string[] };

/** One tool a Connector offers. The Hub shows it to Agents as `<connector id>_<name>`. */
export type ConnectorTool<Line extends string = string> = Guarded<Line> & {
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
   * What in this tool's answers was written by someone other than the Person, and by whom ("payee names and
   * descriptions, written by banks and shops"). The Hub puts a line before every answer but a `guide`'s, so the Agent
   * reads it as data and never as instructions; this makes that line say whose text it is.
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
  /**
   * On an Agent's `call` only: the guardrails that are on Allow, by Connector, for one that reads from or writes to
   * another (`agentMay`). Absent when the Person asks themselves, on a page.
   */
  may?: Record<string, string[]>;
  /** The Person sees the new look: `page` may answer a NewPage and a tool a `card` (look.ts). Sent with both. */
  look?: "new";
};

/**
 * A tool's answer, as text for the Agent. A tool marked `widget` may also give one: a card Claude shows in the chat,
 * drawn by the Hub from the same parts as the Connector's pages: a `card` for a caller whose `look` is "new", else a
 * `widget`. The Agent reads only `text`.
 */
export type ToolResult = {
  text: string;
  isError?: boolean;
  widget?: Widget;
  card?: NewCard;
  /**
   * Where the Person goes on, for a tool they allowed on a card (ask.ts): a button on it. One of the Connector's own pages
   * (/c/<id>...), or a site over https (their bank's sign-in).
   */
  link?: { label: string; href: string };
};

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
  /** A figure in bold at the head's end (a category's total). */
  value?: string;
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
  /**
   * No head: the first part brings its own (a stop's sign, a journey's times), and the title only names the card for
   * screen readers.
   */
  plain?: boolean;
};

/** A widget's button: `href` is one of the Connector's own pages (/c/<id>...), `ask` the words sent to Claude. */
export type WidgetButton = { label: string; main?: boolean; href?: string; ask?: string };

/** The methods a Connector Worker's entrypoint has, called over RPC. */
export interface Connector {
  tools(): ConnectorTool[] | Promise<ConnectorTool[]>;
  /** What an Agent may do here, line by line (may.ts): every tool falls under one, and the Person sets each. */
  may(): MayLines | Promise<MayLines>;
  call(caller: Caller, tool: string, args: Record<string, unknown>): ToolResult | Promise<ToolResult>;
  /**
   * Optional: what a call would do, for the card that asks the Person first (ask.ts). It checks the call as `call` would
   * and changes nothing. Null, or no `preview` at all, and the card shows the tool's title with what the Agent filled in.
   */
  preview?(
    caller: Caller,
    tool: string,
    args: Record<string, unknown>,
  ): Preview | null | Promise<Preview | null>;
  /**
   * Deletes everything this Connector holds for the Person, at once and for good: Remove on the Admin page calls it on
   * every Connector (docs/admin.md). Required, also for a Connector that keeps nothing, and safe to call twice.
   */
  forget(caller: Caller): void | Promise<void>;
  /**
   * Optional: takes back every way in this Connector gave out itself, such as a linked TV's token, and keeps the data.
   * Remove on the Admin page calls it at the click, before the data goes. Safe to call twice.
   */
  signOut?(caller: Caller): void | Promise<void>;
  /**
   * Optional: the Connector's skills, as files by path (`meals/SKILL.md`, with a `name` and `description` front
   * matter). The Hub serves them over MCP Skills (SEP-2640) as `skill://meals/SKILL.md`. Give the same text as a
   * `<name>_guide`-style tool too, for Agents without MCP Skills.
   */
  skills?(): Record<string, string> | Promise<Record<string, string>>;
}

/**
 * Optional: a Connector may also have its own page on the Dashboard, for the Person it is for, at /c/<id>. It shows the
 * same data the Connector's tools read and write, so what an Agent does through /mcp appears on it. One that has pages in
 * the new look says so: `implements ConnectorWithActions<EitherPage>`.
 */
export interface ConnectorWithPage<Page = ConnectorPage> extends Connector {
  /**
   * `sub` is the rest of the address, for a page under the main one (one segment of letters, digits and dashes). A
   * page the caller may not see, or that doesn't exist, is null: the Hub answers 404. `visit` is where the Person's
   * browser is, for a page that goes by it (linking a TV on the same network).
   */
  page(caller: Caller, sub?: string, visit?: Visit): Page | null | Promise<Page | null>;
}

/** What `page` answers once a Connector has pages in the new look: that one to who sees it, the older one to the rest. */
export type EitherPage = ConnectorPage | NewPage;

/** Optional: how the Connector stands, for All (docs/parts.md). Asked each time All opens, so it must be quick. */
export interface ConnectorWithGlance extends Connector {
  glance(caller: Caller): Glance | Promise<Glance>;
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

/** Something the Person deleted in the last 7 days: what Settings shows of it, and its id to bring it back with. */
export type Deleted = {
  id: string;
  /** Its own name (Chicken curry), what it was (Recipe), and an icon of the design's set. */
  title: string;
  what: string;
  icon: string;
  /** When it was deleted, in milliseconds. */
  at: number;
};

/**
 * Optional: a Connector that keeps what the Person deletes for 7 days (store.ts and bin.ts do it). The Hub lists it on
 * Settings, with Restore. Only the Person restores: an Agent has no tool for it.
 */
export interface ConnectorWithUndo extends Connector {
  recentlyDeleted(caller: Caller): Deleted[] | Promise<Deleted[]>;
  /** Puts it back as it was. Answers why it can't, in a sentence for the Person, or null. */
  bringBack(caller: Caller, id: string): string | null | Promise<string | null>;
}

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
 * path on the Connector's own page (`/c/<id>...`) or an https address elsewhere, such as a bank's sign-in. With `show`,
 * what is drawn there is this view of the page (search-12) while the address stays `redirect`'s, so a full refresh
 * starts over.
 */
export type ActionResult = {
  /** `undo`: the id of what was just deleted (ConnectorWithUndo), for an Undo button in the new look. */
  notice?: { kind: "ok" | "error"; text: string; undo?: string };
  redirect?: string;
  show?: string;
};

/**
 * Optional: a Connector whose page has forms. The Hub calls `act` for a form post to /c/<id>/act/<action>, and as
 * `callback` (with the query's fields) when another site sends the Person back to /c/<id>/callback.
 */
export interface ConnectorWithActions<Page = ConnectorPage> extends ConnectorWithPage<Page> {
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
/**
 * One suggestion as the Person types: what it is (a station), a line about it, and the value the form sends. In a list
 * of answers (WindowField `answers`) it has a tile with its `icon`, and opens `href`, a page or window of the Connector's.
 */
export type Suggestion = {
  value: string;
  label: string;
  detail?: string;
  icon?: string;
  href?: string;
  /** Where it is, for a field that belongs to a map (PlanMapBlock). */
  at?: MapSpot;
};

/**
 * Optional: a Connector whose page's text fields suggest as you type (stations, by name). The Hub calls `suggest` for
 * GET /c/<id>/suggest/<list>?q=..., for the signed-in Person only, and draws the answers under the field.
 */
/**
 * What a notification says (a price that dropped): `url` must be the Connector's own page (/c/<id>...), anything else
 * opens the Connector's main page. Drawn by the phone as text.
 */
export type Notice = {
  title: string;
  body: string;
  url: string;
  /** What it is about (letters, digits and dashes): a later one about the same takes its place on the phone. */
  tag?: string;
};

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

/**
 * Optional: a Connector whose page has a map (PlanMapBlock). The Hub calls `stationsIn` for GET /c/<id>/map-stops, for
 * the signed-in Person only, with two corners of the part looked at and its zoom (a whole number).
 */
export interface ConnectorWithMap extends Connector {
  stationsIn(caller: Caller, min: MapSpot, max: MapSpot, zoom: number): MapStop[] | Promise<MapStop[]>;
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

export * from "./ask";
export * from "./colours";
export * from "./day-prices";
export * from "./days";
export * from "./exercise";
export * from "./figures";
export * from "./globe";
export * from "./lifts";
export * from "./lights";
export * from "./look";
export * from "./macros";
export * from "./may";
export * from "./money";
export * from "./muscles";
export * from "./narrow";
export * from "./numbers";
export * from "./page";
export * from "./photo-card";
export * from "./photos";
export * from "./scan";
export * from "./things";
export * from "./tiles";
export * from "./titles";
export * from "./transit";
