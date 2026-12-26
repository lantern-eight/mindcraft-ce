# Cartography

[Cartography for Mindcraft-CE](https://github.com/milkucha/cartography-service) is a separate map service.
The bot sends it the land, and the service builds a terrain map of the Overworld from it. It is off by default.
Start the service, then turn it on in `settings.js` or a profile:

```bash
python main.py --name my-world   # in the cartography-service checkout
```
```json
{ "cartography_enabled": true, "cartography_service_url": "http://127.0.0.1:8090" }
```

What the bot sends depends on fair play. With fair play off, on Java Edition, it sends the chunks the server
sends it, as Mindcraft-CE does. Under fair play, and on Bedrock Edition always, the map is fed from world
memory instead: only what the bot has seen ([docs/world-memory.md](world-memory.md#the-map)).

## Settings

`settings.js` lists every Cartography setting with a comment. A profile can override any of them except
the few marked `settings.js only`. On the MindServer page they are in the section [Map service](mindserver-page.md#a-bots-settings),
which shows them once `cartography_enabled` is on. `topography_handback`, which walks along corridors go by too, is under
Getting around.

Each bot uses the first service URL it finds: its profile's `cartography_service_url`, the
`CARTOGRAPHY_SERVICE_URL` environment variable, `settings.js`, then `http://127.0.0.1:8090`. Give bots
their own URLs to use different services, for example one per world.

`cartography_token` (or the `CARTOGRAPHY_TOKEN` environment variable) is sent to the service as a bearer
token. A profile with its own URL sends only its own token, never the global one.

## Routing

Every walk to a far target asks the service for a route first, not only `!goToCoordinates` and
`!goToRememberedPlace`: the target is far when its chunk isn't loaded, or it is 96 or more blocks away. The
bot then walks the route one waypoint at a time, each with the same walk any other goal gets. Routes only cross
ground the map knows, go around wide water and cliffs, and follow the shoreline when water is in the way.

Where the map can't help, the bot's own long walk takes over ([docs/corridors.md](corridors.md#with-the-map)):
for near targets, when the service can't be reached, when there is no route from where the bot stands, and
from the edge of the land the map knows, on to the target. Routing applies only in the Overworld, and not in
cheat mode to a target with a known height (fair play keeps cheat mode off). Set `topography_routing: false`
to turn it off.

### Hand-back

A routed trip stops and reports to the model when something needs a decision:

- the bot takes damage, or its health or food runs low
- a player comes near or speaks to it
- it reaches a known place or settlement
- night falls with a long way still to go
- the route becomes much longer

A route that comes to the edge of the map, or can't be walked, hands the rest of the trip to the bot's own
long walk instead of to the model.

To change these limits, set `topography_handback` to an object with keys from `LIMITS` in
`src/agent/corridor/hand_back.js`, or, for the checks only a route makes (`damageDrop`, `placeRadius` and the like), from
`HANDBACK` in `src/agent/library/route_travel.js`. A number replaces the default, and `null` or `false` turns that check
off. The same list is used by a long walk along corridors, so one setting covers both:

```json
"topography_handback": { "lowHealth": 4, "playerNear": null }
```

### Getting stuck

With `stuck_recovery` on, which is the default, a stuck bot on a route is handled by stuck recovery
([docs/stuck-recovery.md](stuck-recovery.md)): the route stands aside while recovery works, and its time limit
on a leg counts only time with no new block reached.

With it off, a routed trip handles getting stuck itself instead of the `unstuck` mode: like the mode, it moves
the bot 3 blocks away after 20 seconds without progress, then plans a new route. It does this at most twice per
trip. After that, or if the bot gets stuck again within 10 blocks of an earlier spot, the `unstuck` mode takes
over.
