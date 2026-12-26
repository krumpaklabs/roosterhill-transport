import { countryName, language } from "@roosterhill/connector/words";
// The countries Transitous has timetables for (its feeds/<code>.json), checked 20 Dec 2026. Live times vary by
// country and operator; Transitous adds countries over time, so this list may grow.

export const COUNTRIES: Record<string, string> = {
  AL: "Albania",
  AT: "Austria",
  BA: "Bosnia and Herzegovina",
  BE: "Belgium",
  BG: "Bulgaria",
  CA: "Canada",
  CH: "Switzerland",
  CZ: "Czechia",
  DE: "Germany",
  DK: "Denmark",
  EE: "Estonia",
  ES: "Spain",
  FI: "Finland",
  FR: "France",
  GB: "United Kingdom",
  GR: "Greece",
  HR: "Croatia",
  HU: "Hungary",
  IE: "Ireland",
  IT: "Italy",
  LT: "Lithuania",
  LU: "Luxembourg",
  LV: "Latvia",
  ME: "Montenegro",
  MK: "North Macedonia",
  NL: "Netherlands",
  NO: "Norway",
  PL: "Poland",
  PT: "Portugal",
  RO: "Romania",
  RS: "Serbia",
  SE: "Sweden",
  SI: "Slovenia",
  SK: "Slovakia",
  TR: "Türkiye",
  US: "United States",
  XK: "Kosovo",
};

/** The country code for a code or a name, any letter case; undefined when Transitous doesn't cover it. */
export function countryCode(value: string): string | undefined {
  const v = value.trim();
  if (COUNTRIES[v.toUpperCase()]) return v.toUpperCase();
  const lower = v.toLowerCase();
  return Object.keys(COUNTRIES).find((code) => COUNTRIES[code]?.toLowerCase() === lower);
}

/** A country as the Person reads it; COUNTRIES has the names an assistant uses. */
export const countrySaid = (code: string) =>
  language() === "en" ? (COUNTRIES[code] ?? code) : countryName(code);
