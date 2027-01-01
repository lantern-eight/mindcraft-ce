# Tool Care

A walk that digs its way (through a hill, down a stair, out of a hole) picks a tool for every block it digs.
The pathfinder Mindcraft-CE walks with picks the fastest tool in the bag, whatever it is: a diamond pickaxe
with Fortune for a block of dirt in the way, or the last few uses of the only pickaxe, which then breaks
halfway through a tunnel. A player keeps their good tools for the work they are for, digs their way with a
plain one, and stops using a tool before it breaks. Tool care makes the bot's digs do the same.

## Turning It On or Off

Tool care is **on by default**. To turn it off, in `settings.js`:

```javascript
"tool_care": false,
```

It works with fair play on or off, and on both editions. Off, the pathfinder picks the fastest tool, as in
Mindcraft-CE.

## How It Chooses

For each block a walk would dig, from what is in the bot's bag:

- **A tool down to its last few uses is never used:** eight uses left or fewer, or for a tool with many uses, the
  last 5% of them. Where only such a tool would get a block's drop, the walk treats the block as one its tools
  can't harvest, so a route goes round it; with [stuck recovery](stuck-recovery.md) on, a bot shut in by rock
  digs out by hand instead.
- **A tool that gets the block's drop comes before one that doesn't,** as it does for the pathfinder.
- **A plain tool comes before an enchanted one,** while the plain one digs the block in no more than twice the
  time. A stone or iron pickaxe digs the stone in the way, and the one with Silk Touch or Fortune is kept for
  the ore. A wooden pickaxe is far slower than a diamond one, so it doesn't stand in for it.
- **A cheap tool comes before a dear one** in the same way: stone and wood first, then copper and gold, then iron, then
  diamond. A stone pickaxe digs stone, coal and iron ore, and the iron one is kept for the gold and diamonds that need it.
- Among those, the fastest.

A dig the bot is told to make (`!collectBlocks`, `!digDown`, `!breakBlockAt`) is chosen the same way, except ore with an
enchanted tool in the bag that gets it: that is what Fortune and Silk Touch are for, and there the fastest tool digs.

## A Tool That Broke

In the counts of the bag a broken tool is only gone, as if it had been lost or put away, and a bot would go and look for it. So
the next result says it, once: `Your iron_pickaxe wore out and broke. You still have: stone_pickaxe.` That goes for whatever
breaks in its hand at work: digging, hitting, tilling.

## Limits

- A tool is worn by its uses left, not by what it is: a bot that carries only one pickaxe stops using it when it
  is down to its last uses, even when the walk would need it.
- With nothing in the bag but worn tools, the choice is no tool, and the pathfinder digs with whatever the bot
  holds.

## Code Layout

| File | What it does |
|---|---|
| `src/agent/toolcare/choose.js` | The choice: which item of the bag digs a block on a walk. Touches nothing in the game |
| `src/agent/toolcare/broke.js` | Notices a tool that broke in the hand, and tells it with the next result |
| `src/agent/toolcare/install.js` | Puts the choice in the place of the pathfinder's `bestHarvestTool` once the bot has spawned, and of `bot.tool.equipForBlock`, and keeps the answer for each kind of block while the bag stays the same |

It is a module on the agent's list (`src/agent/modules.js`, [framework.md](framework.md)). Item wear and enchantments are read
from mineflayer's items, which read them the same way on both editions.

## Tests

- `tests/toolcare/toolcare_choose.test.js`: worn tools, plain before enchanted, and the pathfinder answered in its place,
  with real items and blocks from the game's data.
- `tests/toolcare/toolcare_broke.test.js`: a tool that broke is told once, and one that was moved is not.
- Live, on both editions: `tests/live/travel_scenarios.js`, the shut-in scene with tools in the bag (the plain
  pickaxe digs and the enchanted one is kept; a worn pickaxe is left be and the bot digs out by hand).
