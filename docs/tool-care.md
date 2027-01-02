# Tool Care

A walk that digs its way (through a hill, down a stair, out of a hole) picks a tool for every block it digs.
The pathfinder Mindcraft-CE walks with picks the fastest tool in the bag, whatever it is: a diamond pickaxe
with Fortune for a block of dirt in the way, or the last few uses of the only pickaxe, which then breaks
halfway through a tunnel. A player keeps their good tools for the work they are for, digs their way with a
plain one, and stops using a tool before it breaks. Tool care makes the bot's digs do the same. And on long stairs down
it makes the next stone pickaxe on the spot, as a player does, and keeps the iron one.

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

## Digs Made in Any Case

A walk can go round a block. A block the bot is told to dig (`!collectBlocks`, `!digDown`, `!breakBlockAt`), a lid over its
head or a wall it has to get out through it digs in any case. The choice is the same, except:

- **A cheap tool that is nearly worn out is used up first,** where the block takes a tool. A new one costs next to nothing,
  and the bag would fill with old ones.
- **A dear tool with fewer than 500 uses left is kept** for what needs it while a cheap one gets the block, however slowly.
  That is every iron pickaxe; a new diamond one has 1561.
- **There is always one.** With only worn tools left that get the block, it is the cheapest of them: a bot that is shut in
  digs itself out with the last it has, and with none at all by hand, through [stuck recovery](stuck-recovery.md).
- **Ore with an enchanted tool in the bag that gets it** is dug with the fastest: that is what Fortune and Silk Touch are
  for.

## The Next Stone Pickaxe

Ten levels down are thirty blocks of stone, and a stone pickaxe digs 131. Before each step of a stair down (`!digDown`, and a
walk to a place far below), and each block of a gathering job, the bot looks whether it has a pickaxe to spare for the rock: a
wooden, stone, copper or golden one that isn't nearly worn out, or a dear one with 500 uses or more. If it has none:

1. **It makes a stone one** from what it carries: three stones, two sticks or what they are made from, and a table that is near,
   in the bag or made from planks. It digs out a place for the table if nothing is open about it, takes the table along
   again and goes back to where it dug. This is how `!getTool` makes one, and both share the code.
2. **With the stones alone missing, it digs on for them** with what it has, where the rock gives some.
3. **Else a way down ends there, once,** with the iron pickaxe as it was, a few uses left in the stone one to get out by, and
   the reason in the result:

   > Dug down 5 blocks to (5, 65, 0) (your stone_pickaxe (7 uses left) is nearly worn out and your iron_pickaxe (250 uses
   > left) is kept for the ore that needs it. A new stone_pickaxe takes 6 planks (or logs); you carry 31 cobblestone. Asked
   > for again, the dig goes on with your iron_pickaxe).

   Whether that is worth it is for the model to say. Asked for again within five minutes, no more than 16 blocks from there, the
   dig goes on with the iron pickaxe, until that is nearly worn out too: its last uses are kept, as those of any tool.

A job that is after the blocks themselves (`!collectBlocks`) goes on with the iron pickaxe, and stops only before it breaks. With
a good iron one and no cheap one worn out, it makes a stone one only when that takes no planks, or leaves at least 16 (a log counts
as four): the last of the wood may be for what the bot is to make next. A full bag has no room for a new pickaxe: the old one is used up first, which leaves its slot. And a craft that didn't come out
is not tried again for a minute.

**Nothing of this stands between the bot and a way out.** A walk, and a block it is told to break by its place, never ask.
Shut in with no pickaxe to spare, or deep in rock with none it may use on it, the bot makes one before it digs by hand, when it
has what that takes ([stuck recovery](stuck-recovery.md#digging-rock-by-hand)).

## A Tool That Broke

In the counts of the bag a broken tool is only gone, as if it had been lost or put away, and a bot would go and look for it. So it
is told [in passing](brain.md#in-passing), once: `Your iron_pickaxe wore out and broke. You have: stone_pickaxe.` The last
of its kind is told with the place: `Your iron_pickaxe wore out and broke at -549, -40, -799. You have no other pickaxe.` That
goes for whatever breaks in its hand at work: digging, hitting, tilling.

## Limits

- A tool is worn by its uses left, not by what it is: a bot that carries only one pickaxe stops using it when it
  is down to its last uses, even when the walk would need it.
- On a walk, with nothing in the bag but worn tools, the choice is no tool, and the pathfinder digs with whatever the bot
  holds.
- A walk makes no new pickaxe while it has one it may use: it digs rock with the iron one when the stone one is nearly worn out.

## Code Layout

| File | What it does |
|---|---|
| `src/agent/toolcare/choose.js` | The choice: which item of the bag digs a block on a walk. Touches nothing in the game |
| `src/agent/toolcare/new_pickaxe.js` | A pickaxe to spare for the rock ahead: makes a stone one, or says why to stop. Answers the `DIG_TOOL` slot, which the skills ask through `src/agent/library/dig_tool.js` |
| `src/agent/toolcare/broke.js` | Notices a tool that broke in the hand, and tells it with the next result |
| `src/agent/storage/craft_tool.js` | Crafts a tool from what the bag holds, for this and for `!getTool` |
| `src/agent/toolcare/install.js` | Puts the choice in the place of the pathfinder's `bestHarvestTool` once the bot has spawned, and of `bot.tool.equipForBlock`, and keeps the answer for each kind of block while the bag stays the same |

It is a module on the agent's list (`src/agent/modules.js`, [framework.md](framework.md)). Item wear and enchantments are read
from mineflayer's items, which read them the same way on both editions.

## Tests

- `tests/toolcare/toolcare_choose.test.js`: worn tools, plain before enchanted, and the pathfinder answered in its place,
  with real items and blocks from the game's data.
- `tests/toolcare/toolcare_new_pickaxe.test.js`: when a pickaxe is made and when the dig ends, what is said, and whole stairs
  down with tools that wear.
- `tests/toolcare/toolcare_broke.test.js`: a tool that broke is told once, and one that was moved is not.
- Live, on both editions: `tests/live/look_first_scenarios.js`, stairs down with a stone pickaxe near its end, with and without
  the makings of a new one; `tests/live/travel_scenarios.js`, the shut-in scene with tools in the bag (the plain
  pickaxe digs and the enchanted one is kept; a worn pickaxe is left be and the bot digs out by hand; with the makings of a
  new one it digs out with that).
