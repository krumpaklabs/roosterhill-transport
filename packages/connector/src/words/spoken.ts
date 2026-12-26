import type { Caller } from "../index";
import { isLanguage, type Language, speaking } from "./language";

const languageOf = (whom: unknown): Language => {
  const said = typeof whom === "object" && whom !== null ? (whom as Partial<Caller>).language : whom;
  return isLanguage(said) ? said : "en";
};

/**
 * Lets every call of a Connector answer in the language of the Person it is for: its first argument, the `caller`, or
 * only their language where nobody is meant (`may`, `tools`). Written once, under the class.
 */
export function spoken(connector: abstract new (...given: never[]) => object) {
  const calls = connector.prototype as Record<string, unknown>;
  for (const name of Object.getOwnPropertyNames(calls)) {
    const run = calls[name];
    if (name === "constructor" || typeof run !== "function") continue;
    calls[name] = function (this: object, ...given: unknown[]) {
      return speaking(languageOf(given[0]), () => run.apply(this, given));
    };
  }
}
