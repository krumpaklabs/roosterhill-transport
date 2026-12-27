// What RoosterHill keeps in one language and a Person reads in another (docs/languages.md, "What isn't written beforehand"):
// a recipe, a trip idea. It stays kept as it was written, its Original, which everything goes by; only what is shown changes.

import { AsyncLocalStorage } from "node:async_hooks";
import { type Language, language } from "./language";

/** Originals, each with what it is in the language of the Person. */
export type Said = Record<string, string>;

/** Translations by language, as they go along with a copy. */
export type Known = Partial<Record<Language, Said>>;

/** Texts that are translated together, as they belong together: one recipe. `now`: the Person waits for it. */
export type Together = { texts: string[]; now?: true };
/** What a store has for a reader, and what the caller is to have translated (shared/translate.ts): nobody else is given that. */
export type Reading = {
  said: Said;
  todo: Together[];
  /** Every text the Person waits for when it is new, translated or not. */
  awaited?: string[];
};

/** A store that keeps translations of what it holds: its own of the Person, or one for everyone. */
export interface KeepsContent {
  /** In the language given: a store doesn't hear in which language it is asked. */
  content(into: Language, take?: boolean): Promise<Reading> | Reading;
  keepContent(into: Language, said: Said, untried?: string[]): Promise<void> | void;
}

type Now = { language: Language; said: Map<string, string>; back: Map<string, string> };
const reading = new AsyncLocalStorage<Now>();

/** Runs a call with these translations: asRead has them, and so does every text that is filled in (say). */
export const readingWith = <T>(said: Said, run: () => T): T =>
  reading.run(
    {
      language: language(),
      said: new Map(Object.entries(said).map(([text, is]) => [text.toLowerCase(), is])),
      back: new Map(Object.entries(said).map(([text, is]) => [is, text])),
    },
    run,
  );

/** From here on this call shows everything as it was written: "Show the original". */
export function leaveAsWritten() {
  const { said, back } = reading.getStore() ?? {};
  said?.clear();
  back?.clear();
}

const now = () => {
  const with_ = reading.getStore();
  // What is made in another language during the call, for the AI, has the originals.
  return with_ && with_.language === language() ? with_ : undefined;
};

const startsSmall = (text: string) => text.charAt(0) !== text.charAt(0).toUpperCase();

/** A text of ours as the Person reads it, in the capitals it was asked with; as it is when there is nothing else. */
export function asRead(text: string): string {
  const said = now()?.said.get(text.toLowerCase());
  if (said === undefined) return text;
  return startsSmall(text) ? said.charAt(0).toLowerCase() + said.slice(1) : said;
}

/** The other way round: what stands in a field as the Person reads it, and wasn't changed there, is its Original again. */
export const asKept = (typed: string): string => now()?.back.get(typed) ?? typed;

const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase();
/** Whether a text has what was typed in it, as it was written or as the Person reads it; "cevapi" finds "Ćevapi". */
export const readsLike = (text: string, typed: string): boolean =>
  [text, asRead(text)].some((t) => plain(t).includes(plain(typed)));

/** What code goes by, not a Person: a tree of pieces has these beside its texts. */
const NOT_READ = new Set([
  ..."part name id href icon pic src action fields value valueId ask asks send on form undo redirect tone colour kind at".split(
    " ",
  ),
  ..."rules set list product".split(" "),
]);

const inParts = (text: string, between: ", " | "\n"): string => {
  const parts = text.split(between);
  const all: string[] = [];
  for (let from = 0; from < parts.length; ) {
    // The longest first: "Chicken, rice and broccoli" is one name.
    let to = parts.length;
    while (
      to > from + 1 &&
      asRead(parts.slice(from, to).join(between)) === parts.slice(from, to).join(between)
    )
      to--;
    all.push(asRead(parts.slice(from, to).join(between)));
    from = to;
  }
  return all.join(between);
};

/** One text, or several in a line or under each other, each as the Person reads it. */
export function textRead(text: string): string {
  if (text.includes("\n")) return inParts(text, "\n");
  return text.includes(", ") ? inParts(text, ", ") : asRead(text);
}

/** A page, a card or an answer as the Person reads it: its texts, and never a name, an address or what a button sends. */
export function allRead<T>(shown: T): T {
  if (!now()?.said.size) return shown;
  const read = (value: unknown): unknown => {
    if (typeof value === "string") return textRead(value);
    if (Array.isArray(value)) return value.map(read);
    if (value === null || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype)
      return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [
        key,
        // A flight's `to` is where it lands, a button's an address; `pics` are files, or a picture with what it shows.
        NOT_READ.has(key) || (key === "to" && typeof v === "string") || (key === "pics" && Array.isArray(v))
          ? v
          : read(v),
      ]),
    );
  };
  return read(shown) as T;
}
