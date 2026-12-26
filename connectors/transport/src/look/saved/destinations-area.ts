// Your destinations: each to follow at a tap from where the Person is, and the windows to change one.
import type { DrawnWindow, Piece } from "@roosterhill/connector";
import type { End } from "../../data";
import type { SavedDestination } from "../../store";
import { say } from "../../words/words";
import { shortName } from "../../words/written";
import {
  area,
  closes,
  does,
  FROM_MORE,
  goes,
  line,
  list,
  own,
  placeIcon,
  saves,
  sends,
  sheet,
  whereOf,
} from "../bits";
import type { Kept } from "../read";

/** `here`: the page's script fills it in with where the Person is. Not asked for when another From was picked. */
export const fromHere = (k: Kept): Record<string, string> => (k.open.from ? {} : { here: "" });

/** What a tap on a destination sends. */
export const setsOut = (k: Kept, action: "go" | "destination-follow", destination: string) =>
  does(action, { destination, ...fromHere(k) });

/** The place, when the destination isn't called so. */
const placeSays = ({ name, to }: SavedDestination) => {
  const place = shortName(to.name);
  return name.toLowerCase() === place.toLowerCase() ? undefined : place;
};

export function destinationsArea(k: Kept): Piece {
  const title = say("Your destinations");
  if (!k.destinations.length)
    return area(title, {
      part: "blank",
      icon: "map-pin",
      title: say("No destinations yet"),
      note: say("Add where you go often, such as home and work."),
      children: goes(say("Add a destination"), "#destination-new"),
    });
  return area(
    title,
    k.destinations.map((d, i) => {
      const [note, at] = [placeSays(d), whereOf(d.to)];
      return own("destination", {
        name: d.name,
        ...(note ? { note } : {}),
        ...(at ? { at } : {}),
        open: `#destination-${i}`,
        follow: setsOut(k, "destination-follow", d.name),
      });
    }),
    { part: "icon-button", icon: "plus", label: say("Add a destination"), href: "#destination-new" },
  );
}

/** A destination to change, or a new one with the place the page goes to now. */
export function destinationWindow(
  id: string,
  { name, to }: { name?: string; to?: End | undefined },
  back?: { href: string; label: string },
): DrawnWindow {
  const fresh = name === undefined;
  return sheet(
    id,
    fresh ? say("Add a destination") : name,
    [
      own("place-field", { ...(to ? { value: shortName(to.name), id: to.place } : {}), list: "addresses" }),
      {
        part: "field",
        label: say("Name"),
        name: "name",
        value: name ?? "",
        placeholder: say("Work"),
        required: true,
        maxlength: 60,
      },
    ],
    {
      form: does("destination-save", fresh ? {} : { was: name }),
      foot: [
        fresh ? closes() : sends(say("Remove"), does("destination-remove", { name }), { kind: "delete" }),
        saves(say("Save")),
      ],
      ...(back ? { back } : {}),
    },
  );
}

/** Every destination, and a window for each. */
export const destinationWindows = ({ destinations }: Kept): DrawnWindow[] => [
  sheet(
    "destinations",
    say("Your destinations"),
    destinations.length
      ? list(
          destinations.map((d, i) => {
            const note = placeSays(d);
            return line(d.name, {
              icon: placeIcon(d.name),
              ...(note ? { note } : {}),
              href: `#destination-${i}`,
            });
          }),
        )
      : { part: "note", children: say("Add where you go often, such as home and work.") },
    { ...FROM_MORE, foot: goes(say("Add a destination"), "#destination-new", { icon: "plus" }) },
  ),
  ...destinations.map((d, i) =>
    destinationWindow(`destination-${i}`, d, {
      href: "#destinations",
      label: say("Back to your destinations"),
    }),
  ),
];
