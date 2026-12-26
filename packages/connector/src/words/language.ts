// The language of a call: what a Person chose, set once where the call comes in, so that every text, date and number
// written during it follows, without each part of a page passing it on.

import { AsyncLocalStorage } from "node:async_hooks";

/** The languages RoosterHill speaks: English, and Serbian in Latin letters. */
export const LANGUAGES = ["en", "sr"] as const;
export type Language = (typeof LANGUAGES)[number];

export const isLanguage = (value: unknown): value is Language => LANGUAGES.includes(value as Language);

const spoken = new AsyncLocalStorage<Language>();

/** Runs a call, or a part of one, in a language: an email goes in its reader's. */
export const speaking = <T>(language: Language, run: () => T): T => spoken.run(language, run);

/** The language of this call; English where nobody said. */
export const language = (): Language => spoken.getStore() ?? "en";

/** As the browser names it, for dates and numbers. */
const LOCALES: Record<Language, string> = { en: "en-GB", sr: "sr-Latn-RS" };
export const localeOf = (language: Language) => LOCALES[language];

/** For a page's `lang`. "sr" alone may be read as Cyrillic, so Serbian names its letters. */
export const TAGS: Record<Language, string> = { en: "en", sr: "sr-Latn" };

/** The first of ours in a browser's Accept-Language, by how much it wants each; English when it names none. */
export function languageAsked(header: string | undefined): Language {
  const wanted = (header ?? "")
    .split(",")
    .map((one) => {
      const [tag = "", ...rest] = one.trim().toLowerCase().split(";");
      const q = rest.map((r) => /^\s*q=([\d.]+)/.exec(r)?.[1]).find(Boolean);
      return { language: tag.split("-")[0], q: q === undefined ? 1 : Number(q) };
    })
    .sort((a, b) => b.q - a.q);
  return wanted.map((w) => w.language).find(isLanguage) ?? "en";
}

/** Dates as the call's language writes them; `format` as an Intl.DateTimeFormat has it. */
export function datesIn(how: Intl.DateTimeFormatOptions): { format: (at: Date) => string } {
  const made: Partial<Record<Language, Intl.DateTimeFormat>> = {};
  return {
    format: (at) => {
      const now = language();
      made[now] ??= new Intl.DateTimeFormat(localeOf(now), how);
      return made[now].format(at);
    },
  };
}

/** A number as the call's language writes it: 1,234.5 or 1.234,5. */
export const numeral = (n: number, how?: Intl.NumberFormatOptions): string =>
  n.toLocaleString(localeOf(language()), how);

const COUNTRIES: Record<Language, Intl.DisplayNames> = {
  en: new Intl.DisplayNames("en-GB", { type: "region" }),
  sr: new Intl.DisplayNames(LOCALES.sr, { type: "region" }),
};
/** A country by its code, "NL": "Netherlands", or "Holandija". */
export const countryName = (code: string): string => COUNTRIES[language()].of(code) ?? code;
