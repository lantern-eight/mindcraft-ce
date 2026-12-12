# Walking without teleporting

Enable `building_tools: true` globally or in the bot profile. It defaults to
false and works independently of `native_vision` and `allow_vision`. Native
function calling is required.


`walkToCoordinates` is a native action for physically testing a route even when cheat mode is enabled. It uses Mineflayer pathfinding with collisions, without teleporting, digging, placing scaffolding or sprinting. It can open ordinary wooden doors or gates on the route. Example:

```json
{"x":-458,"y":71,"z":489,"closeness":0,"timeoutMs":30000}
```

The destination is interpreted as a block coordinate; by default `closeness: 0` requires the bot's feet to reach that block. A larger radius may also accept an adjacent floor, so use zero to verify a specific floor. The tool reports the start and actual final positions, and on failure includes its reason and nearby block states as clues. These blocks are observations, not proof of the collision cause. It will not claim success when the goal is not reached. Cancellation and timeout stop pathfinding and restore the previous movement settings. If the bot is flying or the target chunk is unloaded, the tool reports the blocker instead of claiming a walk.

In this fork the walk is made as every other walk is, by `goToGoal` (`src/agent/library/skills.js`), held to a
careful trip on foot (`src/agent/library/trip_way.js`): it digs nothing and places nothing, and doesn't sprint or
jump gaps. So the fork's own walking takes part: fair legs under fair play, the trail and corridors for a far
destination, stuck recovery, which digs nothing on such a trip. Under fair play a destination the bot hasn't
seen is walked to rather than refused as unloaded, and the nearby blocks on a failure are the ones it knows,
with a spot it hasn't seen given as `"seen": false`. Native vision's `observeFrom` walks to its viewpoint the
same way (`walkOnFoot` in `src/agent/commands/tools/walk_to_coordinates.js`).

The action is disabled if either `walkToCoordinates` or the existing `goToCoordinates` action is blocked. Restart the application to load new tools.

If the bot makes no meaningful progress for 12 seconds, the action stops and returns a `stuck` result with its last position and nearby blocks. This prevents the general unstuck mode from replacing a failed walking test with its own movement, which can teleport in cheat mode. It does not identify the collision cause by itself.
