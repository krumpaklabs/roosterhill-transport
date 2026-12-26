// What a Person reads, in their language (docs/languages.md). The code holds the English; the Serbian of each stands
// beside it in the words files of its Worker. A text without its Serbian doesn't compile.

import { textRead } from "./content";
import { language, localeOf } from "./language";

export * from "./language";

/** A text that counts something, in Serbian: 1, 21 stavka; 2, 3, 4, 22 stavke; 5, 11, 20 stavki. */
type Counted = { one: string; few: string; other: string };
/** English, and its Serbian. "Next|a step": what stands after | only says which Next it is. */
export type Words = Record<string, string | Counted>;

type Holes<T extends string> = T extends `${string}{${infer Hole}}${infer Rest}` ? Hole | Holes<Rest> : never;
type Filled<T extends string, Given extends string = never> = [Exclude<Holes<T>, Given>] extends [never]
  ? []
  : [holes: Record<Exclude<Holes<T>, Given>, string | number>];

type Texts<W extends Words> = { [K in keyof W & string]: W[K] extends string ? K : never }[keyof W & string];
type Counts<W extends Words> = Exclude<keyof W & string, Texts<W>>;

/** In one go, so what is filled in is never read again as a hole of the text. A recipe's name goes in as the Person reads it. */
const fill = (text: string, holes: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (hole, name: string) => {
    const given = holes[name] ?? hole;
    return typeof given === "string" ? textRead(given) : String(given);
  });

const english = (key: string) => key.replace(/\|.*$/, "");
const plural = new Intl.PluralRules("sr");

/** The `say` and `many` of one Worker, for its own words. */
export function wordsOf<const W extends Words>(serbian: W) {
  /** One text in the language of this call: say("{name} is off", { name }). */
  function say<K extends Texts<W>>(text: K, ...[holes]: Filled<K>): string {
    return fill(language() === "sr" ? (serbian[text] as string) : english(text), holes);
  }

  /** One that counts: many(n, "{n} thing", "{n} things"). `n` is filled in by itself; the words are kept by the last. */
  function many<K extends Counts<W>>(n: number, one: string, other: K, ...[holes]: Filled<K, "n">): string {
    const all = { ...holes, n };
    if (language() === "en") return fill(english(n === 1 ? one : other), all);
    const forms = serbian[other] as Counted;
    return fill(forms[plural.select(n) as keyof Counted] ?? forms.other, all);
  }
  return { say, many };
}

/** "Bank, News and Travel". */
export const listed = (names: string[]): string =>
  new Intl.ListFormat(localeOf(language()), { type: "conjunction" }).format(names.map(textRead));
