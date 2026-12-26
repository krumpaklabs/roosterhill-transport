import type { Inside, Send } from "../look";
import type { LineColour, MapSpot } from "../places";

/** A line as its sign shows it: its short name in its own colours. */
export type LineBadge = { label: string; line: LineColour };
/** What stands before a step: a line's badge, an icon, or where the journey ends (B, as on the map). */
export type StepMark = LineBadge | { icon: string; tone?: "now" | "good" | "bad" } | "end";

/** One line leaving a stop. */
export type DepartureRow = {
  mark: LineBadge;
  to: string;
  track?: string;
  late?: string;
  /** Small and grey under the name: "Timetable". */
  note?: string;
  cancelled?: boolean;
  /** "22" with `unit`, or a clock time or "Now" without one. */
  when: string;
  unit?: string;
  /** The ones after it: "then 52". */
  after?: string;
  href?: string;
  send?: Send;
};

/** One way to get there. */
export type WayRow = {
  from: string;
  to: string;
  fastest?: boolean;
  marks: LineBadge[];
  track?: string;
  note: string;
  value: string;
  unit?: string;
  cancelled?: boolean;
  late?: string;
  href?: string;
  /** In a chat card, in place of `href`: what a tap says for the Person. */
  ask?: string;
};

/** From or To: the words, the place as the planner knows it, and where it is. */
export type PlanEnd = { value?: string; id?: string; at?: MapSpot };

/** A stop a journey calls at; `change` where one gets on or off. */
type Called = { name: string; at: MapSpot; change?: boolean };

type Sketched = {
  calls: Called[];
  label: string;
  /** Each leg's points, in its line's colour; a walk has none. */
  ways: { points: MapSpot[]; line?: LineColour }[];
};

/** The part of the map a sketch stands on: its lines as SVG paths in a drawing of `wide` by `tall`, and the stations near. */
type SketchFrame = {
  low: MapSpot;
  high: MapSpot;
  wide: number;
  tall: number;
  water: string;
  roads: string;
  streets: string;
  rails: string;
  near: { name: string; at: MapSpot }[];
};

type Boxed = { mark: StepMark; title: string; note?: string; until?: string };
/** One step of a journey followed. The browser moves from one to the next (own/transport/follow), so each says all it needs. */
export type FollowedStep = Boxed & {
  /** Over the panel, in the place of its title: "You are there". */
  head?: string;
  sub: string;
  warn?: boolean;
  /** When the stops still to come are reached, the last one to get off at: "In 6 stops" before `note`. */
  calls?: string[];
  next?: Boxed;
  ahead: { mark: StepMark; text: string; time: string }[];
  /** How the Person's location tells this step is over (connectors/transport/src/follow/follow.ts, FollowStep). */
  over?: { at: MapSpot; from: string; way?: MapSpot[] };
  /** In the place of Next: what to do about a ride that doesn't go. On the last step it stands above Done. */
  instead?: { label: string; send: Send };
};

export type Followed = {
  key: string;
  title: string;
  step: number;
  at: number;
  /** The action that is told of each step, with `key`, `step` and `at`. */
  action: string;
  stop: Send;
  /** The windows: every stop, what to be told, and whether to stop. */
  all: string;
  tell: string;
  stopping: string;
  /** The notifications switch (the part "switch"), when there is something to tell of. */
  notify?: Inside;
  /** Keeps where it went as a destination, once arrived. */
  keep?: string;
  steps: FollowedStep[];
};

/** What only this Connector draws: each name with its data (docs/parts.md, "What only one Connector draws"). */
export type TransportOwn = {
  /**
   * The map (maps/plan-map): the stops around, and the journey from A to B. `panel` lies over it to plan with, `follow` to
   * follow a journey with. A tap on a stop sends the action `station` with its `id`, `name` and `at`.
   */
  map: {
    /** For screen readers: the map has no title on the page. */
    title: string;
    /** What it shows when there is no journey on it. */
    view: MapSpot & { zoom: number };
    /** The clock its times are on (Europe/Amsterdam), when it is known. */
    tz?: string;
    /** The journey leg by leg: its `shape` (a polyline at six decimals), or a straight line when nobody knows its way. */
    ways: ({ line?: LineColour } & ({ shape: string } | { between: [MapSpot, MapSpot] }))[];
    calls: Called[];
    /** `home`: over the whole width of its panel on Home. */
    size: "plan" | "ways" | "journey" | "home";
    from: PlanEnd;
    to: PlanEnd;
    station?: string;
    /** `here`: From is where the Person is. `quick`: the destinations, each left out where they are at it (`at`). */
    panel?: {
      here: boolean;
      quick: { label: string; icon: string; at?: MapSpot; send: Send }[];
      swap: Send;
      /** When to go, as a choice; on a phone `when` says it, on a button that opens its window. */
      children: Inside;
      when: string;
      go: Send;
    };
    follow?: Followed;
    /** The places a journey opens on, in place of all of it. */
    open?: MapSpot[];
  };
  /** From and To as two buttons, each opening its window. */
  ends: { from?: string; to?: string; swap: Send };
  /** A place as a field of a form, that suggests stops and addresses. */
  "place-field": PlanEnd & { list: string };
  /** A station's sign: its name, whether its times are live, and a tab per kind of transport. */
  station: {
    id: string;
    name?: string;
    icon?: string;
    live?: boolean;
    more?: string;
    kinds: { label: string; ways: { title?: string; rows: DepartureRow[] }[] }[];
    /** Under each other, as in a window. */
    list?: boolean;
  };
  departures: { rows: DepartureRow[] };
  ways: { rows: WayRow[] };
  /** A destination: a tap opens its window, Follow plans it and starts the journey. Left out where the Person is at it (`at`). */
  destination: {
    name: string;
    note?: string;
    open: string;
    at?: MapSpot;
    follow: Send;
  };
  /** A journey under each other: when, what, and what more there is to know. */
  legs: {
    steps: {
      time: string;
      icon: string;
      now?: boolean;
      title: string;
      track?: string;
      note?: string;
      tag?: { text: string; tone: "good" | "bad" | "now" };
    }[];
  };
  /** The stops of a ride. */
  stops: {
    groups: { title?: string; stops: { time: string; name: string; mine?: boolean; past?: boolean }[] }[];
  };
  /** One vehicle in a line: its badge, track, how it runs and when it leaves. */
  run: {
    mark: LineBadge;
    track?: string;
    tag?: { text: string; tone: "good" | "bad" | "now" };
    when: string;
    unit?: string;
  };
  /** A small map with one ride on it, drawn when its window opens. */
  "small-map": Sketched;
  /** What to do now, in a soft box. */
  now: { icon: string; tone?: "now" | "good" | "bad"; title: string; note: string };
  /** The row that asks the browser where the Person is, and sends that with the form it stands in. */
  here: { label: string };
  /** Stops near the Person, found from where the browser says they are. A tap on one sends `send` with its `id`, `name` and `at`. `card`: on the page, once the Person asked where they are. */
  near: { list: string; send: Send; add?: boolean; card?: boolean };
  /** The button that sends a form of ticks, with how many are ticked: "Add 2 stops". */
  "add-ticked": { one: string; many: string; none: string };
  /** The countries, one to pick at a tap; the search over them leaves what fits. */
  countries: {
    send: Send;
    name: string;
    find: string;
    groups: {
      title: string;
      rows: { value: string; label: string; note?: string; icon?: string; on?: boolean }[];
    }[];
  };
  /** The country goes with the Person: looks once a visit, only where the browser may say where they are already. */
  "country-follows": { on: boolean; now: string; list: string; send: Send };
  /** Puts the journey in the phone's calendar: a file made in the browser. */
  calendar: { label: string; title: string; from: string; to: string; place?: string; note?: string };
  /** A day and a time to pick, in one form: said as "Tomorrow" and "08:00" whatever the device's language. */
  moment: { day: string; today: string; time?: string; required?: boolean };
  /** The journey's way for a chat card, which can load no map: over streets sent along with it, else the way alone. */
  sketch: Sketched & { frame?: SketchFrame };
};
