# Building with block states

Enable `building_tools: true` globally or in the bot profile. It defaults to
false and works independently of `native_vision` and `allow_vision`. Native
function calling is required.

The native `inspectBlock` tool returns the name and state properties at one coordinate. `inspectBlocks` checks a specific exact `type` of construction block in a cube centered on a coordinate; `radius` is limited to 0–4. Both report unloaded areas rather than treating them as air. Under [fair play](fair-play.md) a spot the bot hasn't seen is reported as unseen (`"seen": false`, an `unseen` count, an `unseen` palette entry), never as what the server sent. Do not use `inspectBlocks` for terrain observation or classification; use visual observation or terrain queries instead.

For a building containing multiple materials, `inspectBuilding` reads an inclusive rectangular volume with up to 16 blocks per axis and 4096 cells. For example, `{"minX":-523,"minY":72,"minZ":537,"maxX":-517,"maxY":79,"maxZ":543}` inspects an entire small house. Each returned layer has a `y` and rows ordered by increasing `z`; each space-separated base-36 palette ID corresponds to a block at increasing `x`. The palette gives the block name, state properties and count; air and unloaded cells have distinct IDs. At most 128 distinct states are accepted; inspect a smaller region if the limit is exceeded.

`placeBlockAt` accepts an optional `properties` object with string state values, for example:

```json
{"type":"oak_stairs","x":-499,"y":64,"z":466,"properties":{"facing":"north","half":"bottom"}}
```

The bot validates the requested properties against the server's block registry and reads the result back after placement. A mismatch or unloaded chunk is a failure, not a confirmed placement. Existing matching blocks need no change. In cheat mode, valid block states use `/setblock`. In normal mode the bot turns a block as a player does, by where it stands, where it looks and which side it clicks, walking round first when it has to:

| Property | Blocks | What decides it |
|---|---|---|
| `facing` | Stairs, doors, beds, fence gates, campfires | The way the bot looks |
| `facing` | Chests, furnaces, looms, lecterns, carved pumpkins, repeaters and the like | The other way: they face the bot |
| `facing`, up and down too | Barrels, dispensers, droppers, pistons, observers | The way the bot looks, up and down included |
| `facing` | Ladders, end rods, lightning rods, hoppers, wall torches and signs, and trapdoors on a side | The side it is built off (a trapdoor on a floor or a ceiling faces the bot) |
| `half`, a slab's `type` | Stairs, trapdoors, slabs | The half of the side it clicks, or the block below or above |
| `axis` | Logs, pillars, chains, hay | The side it is built off |

On Bedrock, barrels, dispensers, droppers, pistons and observers go by where the player is instead: they face up or down only for a player right beside the spot whose eye is two blocks over its floor, or under it. So the bot has to stand a block higher than the spot to have a barrel open upward there. A trapdoor on a wall and a fence gate face the player there.

What placing can't give (a door's `hinge`, a double slab, a gate already open) is refused before anything is broken, and so is a spot with no block to build off on a side that would do; the answer names the sides that would. Turning a block that already stands there may mean breaking and replacing it, which costs an item. Neighboring blocks may affect the shape of stairs.

`!fillBlocks` takes the same states after the block's name (`oak_slab[type=top]`), by hand as in cheat mode, whether or not `building_tools` is on. A whole building is better written down as [a plan](building-plans.md), which takes them too.

The inspection tools' descriptions steer the model away from using them on terrain; nothing enforces it. Whether the bot inspects and repairs its work is up to the model.
