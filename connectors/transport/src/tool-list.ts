// What an Agent can ask of Transport (tools.ts answers).
import type { Tool } from "./may";

const place = {
  type: "string",
  description:
    "A stop id from find_stop, a 'lat,lon' pair, or a stop's name (the best match in the Person's country is used).",
};

/** Named to the Agent before each answer that carries it (the tool's `outside`). */
const FROM_OPERATORS = "stop names, line names and notices, written by transport operators";

export const TOOLS: Tool[] = [
  {
    name: "guide",
    line: "see",
    kind: "look",
    title: "How to use Transport",
    description:
      "How to help the Person get around with RoosterHill Transport. Read it before the other tools.",
    inputSchema: { type: "object" },
  },
  {
    name: "find_stop",
    kept: ["country"],
    line: "see",
    kind: "look",
    outside: FROM_OPERATORS,
    title: "Find a stop",
    description: "Finds stops and stations by name, in the Person's country unless another is given.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "What to look for, such as 'Amsterdam Centraal' or 'Slavija'.",
        },
        country: {
          type: "string",
          description: "A country name or ISO code; the Person's country when left out.",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "departures",
    kept: ["count"],
    line: "see",
    kind: "look",
    outside: FROM_OPERATORS,
    title: "Departures from a stop",
    description:
      "What leaves next from a whole station (its trains, metro, trams and buses), with live delays and tracks where the " +
      "operator shares them. The Person sees " +
      "them as a card in the chat.",
    widget: true,
    inputSchema: {
      type: "object",
      properties: {
        stop: place,
        count: {
          type: "number",
          description: "How many, 1 to 20; 8 when left out. At least two of each kind come too.",
        },
      },
      required: ["stop"],
    },
  },
  {
    name: "plan_journey",
    kept: ["time", "arrive_by", "all"],
    line: "see",
    kind: "look",
    outside: FROM_OPERATORS,
    title: "Plan a journey",
    description:
      "Journeys door to door on public transport: each with its walks, lines, stops on the way, tracks and live " +
      "delays, by how the Person travels. Leaves now unless a time is given. It finds no fares and never books. The " +
      "Person sees the first journey as a card in the chat, or with `all` every one.",
    widget: true,
    inputSchema: {
      type: "object",
      properties: {
        from: place,
        to: place,
        time: { type: "string", description: "An ISO date and time, such as 2026-12-21T08:30:00+01:00." },
        arrive_by: {
          type: "boolean",
          description: "True when the time is when to arrive, not when to leave.",
        },
        all: {
          type: "boolean",
          description: "True to show every way found: when the Person asks for other or later ones.",
        },
      },
      required: ["from", "to"],
    },
  },
  {
    name: "follow_journey",
    kept: ["start"],
    line: "follow",
    kind: "change",
    outside: FROM_OPERATORS,
    title: "Follow a journey",
    description:
      "Follows one journey for the Person: their Transport page then says what to do at each step, and their phone tells " +
      "them of it. Only when they ask for it. It takes the place of the one they followed. The Person sees it as a card " +
      "in the chat.",
    widget: true,
    inputSchema: {
      type: "object",
      properties: {
        from: place,
        to: place,
        start: {
          type: "string",
          description: "When it starts, as plan_journey gave it (`start`). The first one now when left out.",
        },
      },
      required: ["from", "to"],
    },
  },
  {
    name: "leaving_soon",
    line: "see",
    kind: "look",
    outside: FROM_OPERATORS,
    title: "Leaving soon",
    description:
      "The next few departures from each stop the Person keeps, and the journey to take now on each of their routes with " +
      "what goes wrong on it: for when their train is, or whether the trains run. The Person sees them as a card in the " +
      "chat.",
    widget: true,
    inputSchema: { type: "object" },
  },
  {
    name: "saved",
    line: "see",
    kind: "look",
    title: "Saved stops and routes",
    description: "The Person's country, the stops they keep and their routes, such as Home to work.",
    inputSchema: { type: "object" },
  },
  {
    name: "save_stop",
    kept: ["country"],
    line: "saved",
    kind: "change",
    title: "Keep a stop",
    description:
      "Keeps a stop on the Person's page, under Your stops. Find it with find_stop first. The Person sees it as a card in " +
      "the chat, with what leaves next.",
    widget: true,
    inputSchema: {
      type: "object",
      properties: {
        stop_id: { type: "string", description: "The id from find_stop." },
        name: { type: "string" },
        lat: { type: "number" },
        lon: { type: "number" },
        country: { type: "string", description: "Its ISO country code, from find_stop." },
      },
      required: ["stop_id", "name", "lat", "lon"],
    },
  },
  {
    name: "remove_stop",
    kept: [],
    line: "saved",
    kind: "delete",
    title: "Remove a stop",
    description: "Takes a kept stop off the Person's page.",
    inputSchema: { type: "object", properties: { stop_id: { type: "string" } }, required: ["stop_id"] },
  },
  {
    name: "save_route",
    kept: [],
    line: "saved",
    kind: "change",
    title: "Save a route",
    description:
      "Saves a trip the Person makes often, such as Home to work, replacing one with the same name.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Its name, such as 'Home to work'." },
        from: place,
        to: place,
      },
      required: ["name", "from", "to"],
    },
  },
  {
    name: "remove_route",
    kept: [],
    line: "saved",
    kind: "delete",
    title: "Remove a route",
    description: "Removes one of the Person's saved routes, by name.",
    inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
  },
  {
    name: "set_country",
    kept: ["country"],
    line: "saved",
    kind: "change",
    title: "Set the country",
    description: "Sets the country the Person is getting around in; stop searches look there first.",
    inputSchema: {
      type: "object",
      properties: { country: { type: "string", description: "A country name or ISO code." } },
      required: ["country"],
    },
  },
];
