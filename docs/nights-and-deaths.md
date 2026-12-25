# Nights and Deaths

A bot that plays for hours on its own dies now and then, and has a night to get through every twenty minutes. This page
is about what helps it past both without a person watching.

- [After a Death](#after-a-death)
- [Settings](#settings)
- [Is It Fair?](#is-it-fair)
- [For Developers](#for-developers)

## After a Death

Once the bot is back in the world, whoever decides what comes next (the Brain, or the one model of a bot without a
Brain) is told what happened ([agent-system.md](agent-system.md#what-wakes-the-brain-unasked)). With `death_recovery`
on, that message says what the bot lost, where it lies, and whether to go back for it:

> What you lost: 1 iron_pickaxe, 34 cobblestone, 3 bread. It was dropped at 40, 60, 0 (overworld).
> Go back for it now, before anything else: it is 41 blocks away, and lies there for 4 min 50 s more.
> You have nothing on you. Health 20, food 20. It is day.

Whether to go is worked out in code, so a weak model doesn't walk an empty-handed bot back to the zombies that killed it.
It says **do not go back**, and which of these it was, when:

| Why not | Told from |
|---|---|
| Nothing was dropped: the bag was empty, or the world keeps it | The bag just before the death, against the one the bot came back with |
| The bot was told to go back for its things before, and died before it got there | Its last death |
| They lie in another dimension | Where it died, and where it is |
| They will be gone before it could be there with 30 seconds to spare. Drops last 5 minutes | The clock, and the way at a slow walk |
| It is night, and a mob killed it there | The death message, and the time of day |
| It is night, and it holds nothing to fight with, whatever killed it | Its bag |
| It died twice within 16 blocks of there in 10 minutes | Its last deaths |

Of several deaths in a row, the one that took the most is the one told of. The words are all it does: it starts no walk
by itself, and the model may decide otherwise.

**The bed it comes back at.** The bot remembers the last bed it slept in, or set its respawn point with, for each world,
over restarts. When it comes back somewhere else after a death, it is told so: the bed is gone or something is in the
way, and it needs to sleep in one again.

## Settings

| Setting | Default | What it does |
|---|---|---|
| `death_recovery` | `true` | Says after a death what was lost, and whether to go back for it |

It asks no model anything of its own.

## Is It Fair?

Everything here is what a player would know: what was in the bag, where they stood, what the death screen said, the time
of day and where they sleep. The drops themselves are never looked up: that they are still there is worked out from the
clock.

## For Developers

| File | What it holds |
|---|---|
| `src/agent/death_recovery/install.js` | Watches the bag, the deaths and the bed, and answers `AFTER_DEATH` and `RESPAWN_BED` |
| `src/agent/death_recovery/decide.js` | Whether to go back, and the words: plain code, no game |
| `src/agent/death_recovery/killer.js` | Which mob a death message names, on either edition |
| `src/agent/library/night.js` | Whether it is night, and for how long |

Tests: `tests/death_recovery/*.test.js`, and live on both editions `tests/live/night_scenarios.js`.
