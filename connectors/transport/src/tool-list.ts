// What an Agent can ask of Transport (tools.ts answers).
import { CAN_COME_BACK } from "@roosterhill/connector/bin";
import { guideInput } from "@roosterhill/connector/skill";
import type { Tool } from "./may";
import { SKILL } from "./skill";
import { say } from "./words/words";

const place = {
  type: "string",
  description:
    "A stop id from find_stop, a 'lat,lon' pair, a stop's name (the best match there is used) or a saved destination's.",
};

/** Named to the Agent before each answer that carries it (the tool's `outside`). */
const FROM_OPERATORS = "stop names, line names and notices, written by transport operators";

export const TOOLS: Tool[] = [
  {
    name: "guide",
    line: "see",
    kind: "look",
    get title() {
      return say("How to use Transport");
    },
    description:
      "How to help the Person get around with RoosterHill Transport. Read it before the other tools.",
    inputSchema: guideInput(SKILL),
  },
  {
    name: "find_stop",
    kept: ["country"],
    line: "see",
    kind: "look",
    outside: FROM_OPERATORS,
    get title() {
      return say("Find a stop");
    },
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
    get title() {
      return say("Departures from a stop");
    },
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
    get title() {
      return say("Plan a journey");
    },
    description:
      "How to get somewhere by bus, tram, metro or train: journeys door to door, by how the Person travels: each with its walks, lines, stops on the way, tracks " +
      "and live delays. It finds no fares and never books. The Person sees the first journey as a card in the chat, or with " +
      "`all` every one.",
    widget: true,
    inputSchema: {
      type: "object",
      properties: {
        from: place,
        to: place,
        time: {
          type: "string",
          description: "An ISO date and time, such as 2026-12-21T08:30:00+01:00; now when left out.",
        },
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
    get title() {
      return say("Follow a journey");
    },
    description:
      "Follows one journey, only when the Person asks: their Transport page then says what to do at each step, and their phone " +
      "tells them of it. It takes the place of the one they followed. The Person sees it as a card in the chat.",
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
    // Where they are is theirs.
    kept: [],
    line: "see",
    kind: "look",
    outside: FROM_OPERATORS,
    get title() {
      return say("Leaving soon");
    },
    description:
      "When the Person's train, tram or bus leaves: the next few departures from each stop they keep in the country they are in, and with `from` the journey " +
      "to take now to each of their destinations there, with what goes wrong on it. Also for whether the trains run. The Person sees them as a card in the " +
      "chat.",
    widget: true,
    inputSchema: {
      type: "object",
      properties: {
        from: { ...place, description: "Where the Person is, if they said so: as for plan_journey." },
      },
    },
  },
  {
    name: "saved",
    line: "see",
    kind: "look",
    get title() {
      return say("Saved stops and destinations");
    },
    description: "The Person's country, the stops they keep and their destinations, such as Home and Work.",
    inputSchema: { type: "object" },
  },
  {
    name: "save",
    kept: ["country"],
    line: "saved",
    kind: "change",
    get title() {
      return say("Keep a stop, a destination or the country");
    },
    description:
      "Keeps a stop on the Person's page, a destination they go to often (in place of one with the same name), or the country they " +
      "are getting around in, where stop searches look first. Find a stop with find_stop first. The Person sees a kept stop as a " +
      "card in the chat, with what leaves next.",
    widget: true,
    inputSchema: {
      type: "object",
      properties: {
        stop: {
          type: "object",
          description: "A stop to keep, as find_stop gave it.",
          properties: {
            id: { type: "string" },
            name: { type: "string" },
            lat: { type: "number" },
            lon: { type: "number" },
            country: { type: "string", description: "Its ISO country code." },
          },
          required: ["id", "name", "lat", "lon"],
        },
        destination: {
          type: "object",
          description: "A destination to keep.",
          properties: {
            name: { type: "string", description: "Such as 'Work'." },
            place,
          },
          required: ["name", "place"],
        },
        country: { type: "string", description: "A country name or ISO code, to get around in from now on." },
      },
    },
  },
  {
    name: "remove",
    kept: [],
    line: "saved",
    kind: "delete",
    get title() {
      return say("Remove a stop or a destination");
    },
    description: `Takes a kept stop or destination off the Person's page; saved has them. ${CAN_COME_BACK}`,
    inputSchema: {
      type: "object",
      properties: {
        stop_id: { type: "string", description: "The stop's id, from saved." },
        destination: { type: "string", description: "Its name, from saved." },
      },
    },
  },
];
