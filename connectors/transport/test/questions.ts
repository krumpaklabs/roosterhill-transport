// What a Person asks their assistant about getting around, and the tool that should answer (docs/transport.md). This says which tools must
// exist and what they must take; it doesn't run a model. `was`: the tool before 25 December 2026, when it was another.

import type { Question } from "@roosterhill/connector/tool-list";

export const QUESTIONS: Question[] = [
  { asks: "Which stop is near Slavija?", tool: "find_stop", args: { query: "Slavija" } },
  { asks: "What leaves from Centraal?", tool: "departures", args: { stop: "Amsterdam Centraal" } },
  {
    asks: "How do I get to Utrecht?",
    tool: "plan_journey",
    args: { from: "Amsterdam Centraal", to: "Utrecht Centraal" },
  },
  {
    asks: "Are there later ones?",
    tool: "plan_journey",
    args: { from: "Amsterdam Centraal", to: "Utrecht Centraal", all: true },
  },
  {
    asks: "I have to be there at nine",
    tool: "plan_journey",
    args: {
      from: "Amsterdam Centraal",
      to: "Utrecht Centraal",
      time: "2026-12-28T09:00:00+01:00",
      arrive_by: true,
    },
  },
  {
    asks: "Tell me when to get off",
    tool: "follow_journey",
    args: { from: "Amsterdam Centraal", to: "Utrecht Centraal" },
  },
  { asks: "When is my tram?", tool: "leaving_soon" },
  { asks: "Is my train running?", tool: "leaving_soon" },
  { asks: "Which stops do I keep?", tool: "saved" },
  {
    asks: "Keep this stop",
    tool: "save",
    args: { stop: { id: "a", name: "Overtoom", lat: 52.36, lon: 4.87 } },
    was: "save_stop",
  },
  {
    asks: "Save my way to work",
    tool: "save",
    args: { route: { name: "Home to work", from: "Overtoom", to: "Zuid" } },
    was: "save_route",
  },
  { asks: "I'm in Serbia this week", tool: "save", args: { country: "Serbia" }, was: "set_country" },
  { asks: "I don't use that stop any more", tool: "remove", args: { stop_id: "a" }, was: "remove_stop" },
  { asks: "Remove Home to work", tool: "remove", args: { route: "Home to work" }, was: "remove_route" },
];
