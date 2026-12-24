# RoosterHill Transport

The public transport connector of RoosterHill: live departures from the stops you keep, journeys door to door with
delays, and the routes you take often, in every country [Transitous](https://transitous.org) covers. It runs as a
Cloudflare Worker that an Agent such as Claude reaches through RoosterHill's MCP server, and it draws its own page
on RoosterHill's Dashboard.

**Data: [Transitous](https://transitous.org/sources/)**, a free, community-run journey planner built on open
timetable data from many operators. Transitous is free for open-source, non-commercial use, which is why this code
is public. Please follow [its usage policy](https://transitous.org/api/) if you reuse it.

This repository is a read-only mirror. RoosterHill's own repository is private; each change to the connector there
is copied here when it is merged. Pull requests are not taken here.

## What is here

- `connectors/transport/`: the Worker. `src/services/transitous.ts` is the Transitous client, `src/tools.ts` the tools an
  Agent calls, `src/ns.ts` NS train prices in the Netherlands, `src/page.ts` and `src/actions.ts` the Dashboard page, `src/store.ts` each person's own store (a
  Durable Object), and `test/` the tests, which never reach Transitous.
- `packages/connector/src/index.ts`: the types every RoosterHill connector shares with the hub; beside it, the
  helpers this one uses, such as `push.ts`, which signs its notifications (each person's key is made in their own store).

Train prices in the Netherlands come from NS's Reisinformatie API, with a key the deploy sets as the Worker's secret
`NS_API_KEY`; no key is in this code. Without one, journeys simply show no prices. The connector keeps nothing about
where a person is: only the stops, routes and country they choose, the journey they follow, and the push address of
each phone they turned notifications on for.

## Licence

MIT, see [LICENSE](LICENSE).
