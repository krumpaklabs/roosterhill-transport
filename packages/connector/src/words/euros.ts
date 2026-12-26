import { language, numeral } from "./language";

/** A whole number of euros, as pages, cards and messages write it: "€1,250"; in Serbian "1.250 €". */
export const eur = (amount: number) => inEuros(numeral(Math.round(amount)));

/** The same around a figure that is written already, with its cents: "€8.70", in Serbian "8,70 €". */
export const inEuros = (figure: string) => (language() === "sr" ? `${figure}\u00a0€` : `€${figure}`);

/** "€64", or "€64.50" when it isn't whole. */
export const eur2 = (amount: number) =>
  inEuros(
    numeral(amount, Number.isInteger(amount) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  );

/** Euros as a Person typed them, as a bare number: "€ 64,50" is "64.50". What it holds is still to be checked. */
export const typedEuros = (text: string | undefined) => (text ?? "").replace(/[€\s]/g, "").replace(",", ".");
