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

- `connectors/transport/`: the Worker. `src/transitous.ts` is the Transitous client, `src/tools.ts` the tools an
  Agent calls, `src/page.ts` and `src/actions.ts` the Dashboard page, `src/store.ts` each person's own store (a
  Durable Object), and `test/` the tests, which never reach Transitous.
- `packages/connector/src/index.ts`: the types every RoosterHill connector shares with the hub.

The connector holds no keys and keeps nothing about where a person is: only the stops, routes and country they
choose.

## Licence

MIT, see [LICENSE](LICENSE).
