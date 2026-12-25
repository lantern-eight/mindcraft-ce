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
| `src/agent/library/wiki.js` | `lookUpOnWiki`: finds the page, reads it and cuts it to what was asked |

## Tests

- `tests/bag_changes/bag_changes.test.js`: the line on the real action runner, for text commands and native tools.
- `tests/search_wiki.test.js`: which page is read, how much of it, and what is said when there is none, with a
  stand-in for the wiki.
- Live, on both editions: `tests/live/crafting_scenarios.js`, a craft and a failed craft as the model reads them.
