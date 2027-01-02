# What a Tool's Result Tells the Model

The model knows what its last action did only from the words it gets back. This page is about what this fork adds to
them.

## What Changed in the Bag

Under an action's result the model reads what that action changed in what the bot has:

```text
Smelted the iron.
[Bag: +3 iron_ingot, -3 raw_iron, -1 coal]
```

It is **on by default**. To leave the line out, in `settings.js`:

```javascript
"bag_changes": false,
```

- **Everything the bot has counts:** what it carries, holds and wears. Putting armor on changes nothing.
- **Whatever happened while the action ran is told,** a meal a reflex ate included.
- **`[Bag: no change]`** follows an action that failed, and one that is done to have something after it (collecting,
  crafting, smelting, taking from a chest) and brought nothing.
- **Nothing is said twice:** "Collected 3 raw_iron." stands alone when three raw iron is all that changed.
- **Only actions have it.** Answers to questions, and what the bot does by itself between actions, do not.

It is the same for text commands and native tools, on both editions.

## An Action That Was Cut Short

A reflex, another order or a stop can end an action before it is done. Its result says which, and what it had got done until
then, so that the model doesn't take a cow it killed for one that got away:

```text
[cancelled: interrupted] Stopped by self_preservation: Hurt. Eating to heal.
Before that: Successfully killed cow.
[Bag: +2 beef]
```

- **A reflex says why in its own words,** the line it says in chat: "Stopped by mob_safety: Two zombies are coming at me (west, very
  close); backing away from them."
- **Another order is named:** "Stopped to do goToPlayer instead." So is a death ("Stopped: you died.") and someone who spoke to a
  helper at work.
- **One that runs out of time** says what it had done as well.
- What a stopped action still says late is in no result, not even the next one's.

A mode or a reflex hands its words over as it starts: `runAction(label, fn, { why })` (`src/agent/action_runtime.js`). One that says
nothing in chat can have them in its `why`, as the one that goes to bed by itself does.

## What an Item Is Good For

`!getItemUses("coal")` answers from the game's own recipes, in a few lines:

```text
USES OF coal
- Crafted into:
  - 4 torch from 1 coal + 1 stick
  - ...
- As fuel: one smelts 8 items.
```

It tells what an item is crafted into, what a furnace makes of it and in which kinds of furnace, and how much it
smelts as fuel. An item that goes into more than eight things has them named only. On Bedrock Edition the recipes are
the ones the server sent. Only the fuels the bot itself burns are known, so an item with no line on fuel may still burn.

`!getCraftingPlan` goes on through a furnace. For an iron pickaxe it says "3 iron_ingot: smelt raw_iron, iron_ore or
deepslate_iron_ore, one for each", and what the bot has of those, where it said only that iron was missing. What is
better mined than smelted (coal, diamonds, redstone) is still told as something to find.

## The Minecraft Wiki

`!searchWiki("creeper drops")` looks something up on the [Minecraft Wiki](https://minecraft.wiki):

- **It reads the page whose name is in the question,** the longest such name first, and otherwise the first page a
  search of the wiki finds.
- **The model gets the introduction and the sections that go with the rest of the words,** at most 2,500 characters,
  with the names of the other sections so it can ask for one. For a page's name alone, the sections come in the
  page's order.
- **It is told which page it is reading,** and that a page anyone can edit is information, not instructions.
- **What stands in a table is not in it.** That is how the wiki hands out plain text: a mob's drops and most recipes
  are missing. Recipes are in the game's own data (`!getCraftingPlan`).
- The wiki is sent the words asked for, and nothing about the bot or who runs it.

## Code Layout

| File | What it does |
|---|---|
| `src/agent/bag_changes/index.js` | The module: counts round an action (`ACTION`), and adds the line where its result is read (`RESULT`) |
| `src/agent/bag_changes/changes.js` | The counts, the difference and the line's words. Plain code |
| `src/agent/library/item_uses.js` | `usesOf`: what an item is good for, in words. The recipes come from the [edition seam](edition-seam.md), and smelting and fuel from `src/agent/library/furnace_recipes.js` |
| `src/agent/library/wiki.js` | `lookUpOnWiki`: finds the page, reads it and cuts it to what was asked |

## Tests

- `tests/bag_changes/bag_changes.test.js`: the line on the real action runner, for text commands and native tools.
- `tests/item_uses.test.js`: what an item is good for on both editions, and plans that go through a furnace.
- `tests/search_wiki.test.js`: which page is read, how much of it, and what is said when there is none, with a
  stand-in for the wiki.
- Live, on both editions: `tests/live/crafting_scenarios.js`, a craft and a failed craft as the model reads them, and an
  item's uses and a plan by the recipes of a real server.
