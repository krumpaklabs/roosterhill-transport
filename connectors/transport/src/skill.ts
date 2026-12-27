// The Transport skill. Served over MCP Skills as skill://transport/SKILL.md, and as the transport_guide tool for
// Agents without MCP Skills.

import type { Skill } from "@roosterhill/connector/skill";

const TEXT = `---
name: transport
description: "Help the Person get around on public transport with RoosterHill Transport: departures from a stop, planning a journey door to door with live delays, their kept stops and destinations such as Home and Work. Use for how to get somewhere today by bus, tram, metro or train, also when they don't say RoosterHill. Not for flights and trips with nights."
---

# Getting around with RoosterHill Transport

Transport plans journeys and shows departures from Transitous, a free planner over open timetables and live data
for about 37 countries. The tools are named with a transport_ prefix (transport_plan_journey). The Person's page is
https://roosterhill.app/c/transport.

- Stops: find_stop gives ids; pass an id, a 'lat,lon' pair or a stop's name to the other tools. A name picks the
  best match in the Person's country (saved shows it; save with country changes it). The name of one of their
  destinations (Home, Work) is a place too.
- Journeys: plan_journey gives each leg with its line, stops on the way, tracks and live delays. Say when to leave,
  the lines in order, where to change and any delay ("Leave at 08:12: tram 2 to Centraal, then the Intercity from
  track 5, 3 minutes late, in Utrecht at 09:01").
- plan_journey goes by how the Person travels (the kinds they take, how far they walk, step-free), set on their page.
  With all it shows every way: for "other ones" or "later". Ask for all only when they want to choose.
- "Follow it", "take me there" or "tell me when to get off": follow_journey with the same from and to, and the start
  of the journey they mean. It puts the steps on their page and phone. Notifications are theirs to turn on there,
  and come only while they follow a journey: never promise a warning for a journey they don't follow.
- leaving_soon is for "when is my tram" and "do my trains run": what leaves from their stops, and with from (where they
  are, once they said it) the way to each destination now, with what goes instead when one is in trouble.
- Live times exist only where the operator shares them; otherwise times are the timetable. Say which.
- Kept stops and destinations are the Person's own: save and remove them only when asked.
- Transport finds no fares, sells no tickets and never books. It is not for a flight, or a trip with nights. It has no
  prices of long-distance buses, trains and ferries either: say so, and that the operator's site has them.
- Always credit the data to Transitous (https://transitous.org/sources/) when showing results.
`;

export const SKILL: Skill = { id: "transport", text: TEXT };
