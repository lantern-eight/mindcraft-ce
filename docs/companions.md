# Companions and helpers

What makes a bot more than its last instruction: who it is, whom it listens to, the people it knows, what it remembers of its days and what it feels like doing.

`agent_mode` in `settings.js` says what kind of bot you have:

| Mode | What it is |
| :--- | :--- |
| `"companion"` (default) | A player with a life of its own. It talks in its own voice and does what you ask first |
| `"helper"` | Does what it is asked, at once and in few words, and starts nothing by itself |
| `false` | Neither, as in Mindcraft-CE |

A [profile](profiles.md) can name its own `agent_mode`, so one bot can be a helper among companions.

## Who the bot is

Three optional keys of a profile give the bot a character:

```json title="gruff.json"
{
  "name": "gruff",
  "model": "andy/auto/mindcraft",
  "personality": "A gruff old miner who loves copper and distrusts horses.",
  "speech_examples": ["Hrm. Copper again.", "Mind the lava, will you."],
  "chattiness": "quiet"
}
```

`chattiness` is `quiet`, `normal` or `chatty`. A helper is quiet unless its profile says otherwise. The models that speak for the bot are told all of this: the Brain, the RP voice and a single agent. The Task, which only acts, is not. What the bot reports stays exact whatever its character.

## Whom it listens to

In open chat the bot works out whom each line is for, without asking a model (`addressing`, on by default):

1. **A name decides.** "Bob, come here" and "thanks bob" are for Bob. "Give Bob some iron" only speaks of him. "Hi everyone" is for everyone.
2. **Then who was talking with whom.** After you two have spoken, what you say next is for the bot. After two players have, it may not be.
3. **Then who is nearest.** With several bots about, the one nearest to you that it can see answers.

What is said to others is overheard: the bot knows of it for five minutes, and does not answer. Where it can't tell, the bot answers only if it has something to add, and a `quiet` one stays out of it. A whisper (`/msg <bot>`) is always for the bot.

> [!TIP]
> With several bots you no longer need to whisper to each. Call one by name, or walk up to it.
