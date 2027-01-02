# Storing Valuables

Someone who finds diamonds puts them away before a creeper or some lava can have them. The bot does the same by itself:
in a chest at its home or, far from home, in one camp chest that it comes back to.

```js
"stash_valuables": true,   // in settings.js or a profile
"stash_limits": { "gems": 1, "metals": 6, "dusts": 10, "trip": 48, "apart": 100 },
```

It needs [putting away and fetching](chest-sorting.md#putting-away-and-fetching) on, works with fair play on or off, and
takes effect without a restart. With `false`, putting things away is up to the model.

## What Goes, and When

| Kind | From how many on | When |
|---|---|---|
| **Gems**: diamonds, emeralds, netherite and ancient debris | 1 | As soon as their vein is mined, also in the middle of a job |
| **Metals**: iron, gold. Ore, raw metal, ingots and blocks of one metal count together | 6 | Between two jobs |
| **Dusts**: lapis, redstone | 10 | Between two jobs |

"Between two jobs" is before the first call of a new job that takes the bot off somewhere or has it dig, or when it has
been idle for eight seconds. With no Brain, each message it answers is a job. What the model reads first in that call's
result is what was put away and where.

**What the work in hand needs stays in the bag.** A job to craft an iron pickaxe keeps three ingots, one that smelts, trades
or enchants keeps the lot, and what the bot fetched or crafted is left alone for a quarter of an hour. Of its goals the bot
goes by the next step: metal for it is kept, and gems only once there are enough of them for the piece it names.

**Not now** when a hostile mob is within 16 blocks, at 10 health or less, or at night, unless it is shut in and the chest is
beside it. After a try that failed it waits ten minutes, and one after a try that was cut short.

## Where It Goes

- **Home** is the place saved as "home" (or "base"), and it is never moved. With none saved it is [where the bot's own chest,
  furnace and bed stand](world-memory.md#home). Without those, a chest of the bot's own becomes home, or else its bed. With neither, it puts a chest down where it is and saves that spot.
- **Near home** it walks back, puts away what it need not carry (only the valuables, in the middle of a job), and
  returns to where it was.
- **Far from home**, it puts a chest down where it is: a camp, for valuables alone. Later finds go into the same one. There is
  a new camp only where home and every chest it may use are more than 100 blocks away (`apart`). Height counts double,
  so 50 blocks down is far.
- **On its way home** from within 32 blocks of a camp, it takes the camp's valuables along if there is room, and
  puts them in the chest at home when it gets there.
- **Before a trip from home** of 48 blocks or more (`trip`), it puts on the better armor and leaves behind all but
  [what it packs](chest-sorting.md#putting-away-and-fetching) and what the job names.

It carries one chest for this. Without one it makes one, of three logs or eight planks and a crafting table. With no wood
either, the model is told so once. Only chests of its own and shared ones are used, [those of bots it plays with](chest-sorting.md#chests-of-bots-that-play-together)
among them, never a player's, an unclaimed one or loot.

## With a Player

A bot that follows a player, stands idle beside one, or is on a job of theirs doesn't go off by itself. It says once
"I'm carrying 5 diamonds. Want me to put them away in a chest?", and stays. It asks again only about something new. On a
yes the model uses `!stash`, which puts away all it carries of these kinds, however little.

## What the Models Are Told

With each request, where valuables lie as the bot last saw it, the nearest three chests (this needs
[world memory](world-memory.md)):

```
Put away: 5 diamonds and 12 iron in your chest at home (3, 64, -2); 2 gold in your camp chest at 157, -40, 0.
```

## Testing

`tests/stash/*.test.js` need no server. The live scenes have a home and a tunnel 160 blocks off:

```bash
node tests/live/stash_scenarios.js                     # needs MC_TEST_JAVA and MC_TEST_SERVER_JAR
node tests/live/stash_scenarios.js --edition=bedrock   # needs Docker, for its server
```

## Where It Lives

`src/agent/stash/`: `worth.js` (what goes and what stays), `spots.js` (where to, and what counts as a trip), `new_chest.js`
(making a chest and putting it down) and `install.js` (the module). Whose a chest is, and putting things in, is chest
storage's, asked through the `OWN_CHESTS` slot (`src/agent/storage/points.js`).
