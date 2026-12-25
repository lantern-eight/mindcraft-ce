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
