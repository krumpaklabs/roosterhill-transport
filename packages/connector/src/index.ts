// What every Connector Worker offers the Hub over its service binding (ADR 0002). The Hub decides who is asking, from
// the Person Access signed in; a Connector never reads that from anything an Agent sends.

import type { Renamed } from "./agent/old-names";
import type { Preview } from "./ask";
import type { DrawnCard, DrawnPage } from "./look";
import type { Guarded, MayLines } from "./may";
import type { MapSpot, MapStop } from "./places";
import type { FromBank, FromTravel } from "./shared/bank-and-travel";
import type { FromFitness } from "./shared/from-fitness";
import type { Glance } from "./shared/glance";
import type { Language } from "./words/language";

/** A JSON Schema object, as MCP carries a tool's input. */
export type JsonSchema = { type: "object"; properties?: Record<string, unknown>; required?: string[] };

/** One tool a Connector offers. The Hub shows it to Agents as `<connector id>_<name>`. */
export type ConnectorTool<Line extends string = string> = Guarded<Line> & {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  /**
   * The tool may answer with a `card`, which the Agent's app shows in the chat (MCP Apps). Marked here because the Agent
   * learns which tools have one when it lists them, before any call.
   */
  widget?: boolean;
  /**
   * The arguments whose values the Hub may write to the activity log (a date, a recipe's name). Of every other one the
   * log says only that it was sent, and how big it was. Name none that carries something the Person wouldn't want copied
   * outside this Connector's store: an amount, a weight, an address, someone's words. `mayFaults` wants every tool with
   * arguments to say it, also when that is none.
   */
  kept?: string[];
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
  /** What the Person reads, also what this call answers to them (words/words.ts); English when absent. */
  language?: Language;
  /**
   * The Invite list, in lower case: everyone who can sign in to RoosterHill. The Hub gives it only to a Connector that
   * lets People share something (Travel's trips, Bank's collections), and only on `call` and `act`, so it can refuse to share with
   * anyone else. Absent means the Hub didn't say: share with nobody.
   */
  invited?: string[];
  /**
   * What the calorie calculator needs of this Person's Fitness, for Meals only, on `call`, `page` and `act`: the Hub asks
   * Fitness itself, so no Connector reaches another. Absent while the Person's Fitness is off.
   */
  fitness?: FromFitness;
  /** The Person's own payments, for Travel only, on `page` and `act`: never on an Agent's call. Absent while Bank is off. */
  bank?: FromBank;
  /** The Person's own trips, for Bank only, on `page` and `act`: never on an Agent's call. Absent while Travel is off. */
  travel?: FromTravel;
  /** Where the Person can forward a booking to, for Travel only, on `page` and `act`. Absent while no mail comes in. */
  mailIn?: string;
  /** A way can be followed in the Person's Transport, for Travel only, on `page`. Absent while Transport is off. */
  follows?: true;
  /** They have Sports on, for Travel only, on `page` and `act`: its ideas may have a game. Absent while Sports is off. */
  sports?: true;
  /** They have TV on, for Sports only, on `page` and `act`: a game may be on a channel of theirs. Absent while TV is off. */
  tv?: true;
  /** Whether the Person has a PIN on this Connector's pages, on `page` only (ConnectorWithPin). */
  pin?: boolean;
};

/**
 * A tool's answer, as text for the Agent. A tool marked `widget` may also give a `card`: shown in the chat, drawn by the
 * Hub from the same pieces as the Connector's pages. The Agent reads only `text`.
 */
export type ToolResult = {
  text: string;
  isError?: boolean;
  card?: DrawnCard;
  /**
   * Where the Person goes on, for a tool they allowed on a card (ask.ts): a button on it. One of the Connector's own pages
   * (/c/<id>...), or a site over https (their bank's sign-in).
   */
  link?: { label: string; href: string };
};

/** The methods a Connector Worker's entrypoint has, called over RPC. */
export interface Connector {
  /** `language`: what the titles are read in, on the Dashboard; an Agent reads them in English. */
  tools(language?: Language): ConnectorTool[] | Promise<ConnectorTool[]>;
  /** What an Agent may do here, line by line (may.ts): every tool falls under one, and the Person sets each. */
  may(language?: Language): MayLines | Promise<MayLines>;
  /**
   * The Person reads this language from now on (`caller.language`; English when absent): kept for what the Connector writes
   * while nobody asks it anything, a notification above all. Required, also for a Connector that never does.
   */
  speaks(caller: Caller): void | Promise<void>;
  call(caller: Caller, tool: string, args: Record<string, unknown>): ToolResult | Promise<ToolResult>;
  /** Whether this call falls under its tool's `also` line too (may.ts). Asked only for a tool that names one; it changes nothing. */
  also?(caller: Caller, tool: string, args: Record<string, unknown>): boolean | Promise<boolean>;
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
  /**
   * Optional: a call of a tool by the name it had before (old-names.ts), as the call it is now. The Hub asks only about a
   * name that isn't in `tools()`. Null for a name it never had.
   */
  renamed?(tool: string, args: Record<string, unknown>): Renamed | null | Promise<Renamed | null>;
}

/**
 * Optional: a Connector may also have its own page on the Dashboard, for the Person it is for, at /c/<id>. It shows the
 * same data the Connector's tools read and write, so what an Agent does through /mcp appears on it.
 */
export interface ConnectorWithPage extends Connector {
  /**
   * `sub` is the rest of the address, for a page under the main one (one segment of letters, digits and dashes). A
   * page the caller may not see, or that doesn't exist, is null: the Hub answers 404. `visit` is where the Person's
   * browser is, for a page that goes by it (linking a TV on the same network).
   */
  page(caller: Caller, sub?: string, visit?: Visit): DrawnPage | null | Promise<DrawnPage | null>;
}

/** Optional: how the Connector stands, for All (docs/parts.md). Asked each time All opens, so it must be quick. */
export interface ConnectorWithGlance extends Connector {
  glance(caller: Caller): Glance | Promise<Glance>;
}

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
 * Optional: a Connector that keeps what the Person deletes for 7 days (store/store.ts and store/bin.ts do it). The Hub lists it on
 * Settings, with Restore. Only the Person restores: an Agent has no tool for it.
 */
export interface ConnectorWithUndo extends Connector {
  recentlyDeleted(caller: Caller): Deleted[] | Promise<Deleted[]>;
  /** Puts it back as it was. Answers why it can't, in a sentence for the Person, or null. */
  bringBack(caller: Caller, id: string): string | null | Promise<string | null>;
}

/**
 * Optional: a Connector the Person can put a PIN on (docs/adr/0026). The Hub locks its pages and what others show of it; with
 * `pinned` on, what it writes by itself (notifications, emails, what stands behind the bell) says no amounts, and nothing it was told
 * before does either. Its page has a row that opens the Hub's window #pin.
 */
export interface ConnectorWithPin extends ConnectorWithPage {
  pinned(caller: Caller, on: boolean): void | Promise<void>;
}

/** Optional: a Connector that keeps something for the Person, who can delete all of it on Settings. */
export interface ConnectorWithData extends Connector {
  /**
   * Deletes everything it holds for the Person, for good: they start again as if new. Unlike `forget`, they stay. Only the
   * Person does this: there is no tool for it.
   */
  empty(caller: Caller): Promise<void>;
}

/** What the Person's browser told the Hub when they used a page form: the Connector may pass it on (to a bank, say). */
export type Visit = { ip?: string; userAgent?: string };

/**
 * What a page action answers: a line to show on the page, or where to send the browser next. `redirect` is either a
 * path on the Connector's own page (`/c/<id>...`) or an https address elsewhere, such as a bank's sign-in. With `show`,
 * what is drawn there is this view of the page (search-12) while the address stays `redirect`'s, so a full refresh
 * starts over.
 */
export type ActionResult = {
  /** `undo`: the id of what was just deleted (ConnectorWithUndo), for an Undo button. */
  notice?: { kind: "ok" | "error"; text: string; undo?: string };
  redirect?: string;
  show?: string;
  /** With `show`: that view has something that must not be kept, such as where the Person is, so going back doesn't bring it. */
  once?: true;
};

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
    /** What came from the form's file field, checked by the Hub: photos, or a document (Upload). */
    upload?: Upload,
  ): ActionResult | Promise<ActionResult>;
}

/** The picture types a photo field takes, and its size limit (a Durable Object's row holds 2 MB). */
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/** The picture types a page shows of a Connector's files; some sites have theirs as AVIF. */
export const SHOWN_TYPES = [...PHOTO_TYPES, "image/avif"] as const;
export const PHOTO_MAX_BYTES = 2_000_000;

/** The most photos one form sends (pages of a book). */
export const PHOTO_MOST = 6;
/** The documents a file field takes besides, and their size limit. A CSV file comes as a field's text. */
export const DOCUMENT_TYPES = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
} as const;
export const DOCUMENT_MAX_BYTES = 5_000_000;

type SentFile<T extends string> = { type: T; bytes: ArrayBuffer };
export type SentPhoto = SentFile<(typeof PHOTO_TYPES)[number]>;
export type SentDocument = SentFile<(typeof DOCUMENT_TYPES)[keyof typeof DOCUMENT_TYPES]>;

/** What the Person sent with a form: a photo, with `more` of them when the field takes several, or one document. */
export type Upload = { field: string; name: string } & ((SentPhoto & { more?: SentPhoto[] }) | SentDocument);

/** Whether a file is a photo, for a field that takes nothing else. */
export const isPhoto = <T extends { type: string }>(file: T): file is T & SentPhoto =>
  (PHOTO_TYPES as readonly string[]).includes(file.type);

/**
 * One suggestion as the Person types: what it is (a station), a line about it, and the value the form sends. In a list
 * of answers it has a tile with its `icon`, and opens `href`, a page or window of the Connector's.
 */
export type Suggestion = {
  value: string;
  label: string;
  detail?: string;
  icon?: string;
  href?: string;
  /** Where it is, for a field that belongs to a map. */
  at?: MapSpot;
};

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

/** What a Connector used of something that runs out, for everyone together: "Searches this month", 31 of 250. */
export type CostLine = { title: string; icon: string; says: string; used: number; of: number };

/** Optional: a Connector that costs something. The Hub shows it to Operators only, on the Admin page. */
export interface ConnectorWithCosts extends Connector {
  costs(): CostLine[] | Promise<CostLine[]>;
}

/** Something of a Connector that each Person has so many of: "Flight searches a month". */
export type LimitLine = {
  /** Its name in what `allow` gets: letters. */
  id: string;
  title: string;
  /** What to know before setting it. */
  note?: string;
  icon: string;
  /** What it begins with when it is set, and the most that can be. */
  start: number;
  most: number;
};

/** Optional: a Connector with limits for each Person, which Operators can set. */
export interface ConnectorWithLimits extends Connector {
  limits(): LimitLine[] | Promise<LimitLine[]>;
  /** What this Person has from now on, by the limits' ids; null for the usual ones. What they used stays counted. */
  allow(caller: Caller, limits: Record<string, number> | null): void | Promise<void>;
}

/** What a list of suggestions may be called: letters, digits and dashes, with a shared trip's id (36) among them. The Hub refuses others. */
export const SUGGEST_LIST = /^[A-Za-z0-9-]{1,64}$/;

/**
 * Optional: a Connector whose page's text fields suggest as you type (stations, by name). The Hub calls `suggest` for
 * GET /c/<id>/suggest/<list>?q=..., for the signed-in Person only, and draws the answers under the field.
 */
export interface ConnectorWithSuggest extends Connector {
  suggest(caller: Caller, list: string, q: string): Suggestion[] | Promise<Suggestion[]>;
}

/**
 * Optional: a Connector whose page has a map. The Hub calls `stationsIn` for GET /c/<id>/map-stops, for
 * the signed-in Person only, with two corners of the part looked at and its zoom (a whole number).
 */
export interface ConnectorWithMap extends Connector {
  stationsIn(caller: Caller, min: MapSpot, max: MapSpot, zoom: number): MapStop[] | Promise<MapStop[]>;
}

/**
 * Optional: a Connector with files of the Person's own, such as a recipe's photos, which the Hub serves at
 * /c/<id>/file/<name> to that Person only. Null when there is no such file. Only SHOWN_TYPES are served.
 */
export interface ConnectorWithFiles extends Connector {
  file(caller: Caller, name: string): FileBody | null | Promise<FileBody | null>;
}

type FileBody = { type: string; bytes: ArrayBuffer };

/**
 * An email a Connector wants sent, such as a price alert. A Connector holds no mail key of its own: the Hub collects
 * them on its timed job and sends each through its own mailer, and only to a Person on the Invite list. `to` is a
 * Person's email, or "operators en" for the Operators who read that language
 * (`toOperators` writes one in each).
 */
export type ConnectorMail = { id: number; to: string; subject: string; text: string };

/** Optional: a Connector that sends email. The Hub calls `takeMail` every 5 minutes and `mailSent` after sending. */
export interface ConnectorWithMail extends Connector {
  takeMail(): ConnectorMail[] | Promise<ConnectorMail[]>;
  mailSent(ids: number[]): void | Promise<void>;
}

export * from "./ask";
export * from "./home";
export * from "./look";
export * from "./may";
export * from "./news";
export * from "./places";
export * from "./shared/bank-and-travel";
export * from "./shared/from-fitness";
export * from "./shared/glance";
export * from "./things/figure";
export * from "./things/lights";
export * from "./things/muscles";
