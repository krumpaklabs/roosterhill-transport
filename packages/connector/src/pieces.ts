// Short ways to say the pieces every page is made of: its buttons, rows and windows.
import type { DrawnWindow, Inside, Piece, Send } from "./look";
import { say } from "./words/shared";

type Look = { kind?: "main" | "delete"; icon?: string; wide?: boolean; opens?: boolean };

export const does = (action: string, fields?: Record<string, string>): Send => ({
  action,
  ...(fields ? { fields } : {}),
});
export const goes = (label: string, href: string, look: Look = {}): Piece => ({
  part: "button",
  label,
  href,
  ...look,
});
export const sends = (label: string, send: Send, look: Look = {}): Piece => ({
  part: "button",
  label,
  send,
  ...look,
});
export const saves = (label: string): Piece => ({ part: "button", label, kind: "main", submit: true });
export const done = () => goes(say("Done"), "#close", { kind: "main" });
export const area = (title: string | undefined, children: Inside, aside?: Inside): Piece => ({
  part: "area",
  ...(title ? { title } : {}),
  ...(aside ? { aside } : {}),
  children,
});
export const list = (children: Inside): Piece => ({ part: "rows", children });
export const line = (
  title: Inside,
  more: Omit<Extract<Piece, { part: "row" }>, "part" | "title"> = {},
): Piece => ({ part: "row", title, ...more });
export const sheet = (
  id: string,
  title: string,
  children: Inside,
  more: Partial<DrawnWindow> = {},
): DrawnWindow => ({ id, title, children, ...more });

type DayField = { name: string; label: string; value?: string };
/**
 * The first and the last day of something, on months that scroll: drag from one to the other, or tap both. Without `to`
 * it is one day. With an action of its own it sends once both are picked.
 */
export type DayRange = {
  label: string;
  from: DayField;
  to?: DayField;
  first: string;
  last: string;
  today?: string;
  under?: Record<string, { text: string; good?: boolean }>;
  /** Says how many nights are between them. */
  nights?: boolean;
};
