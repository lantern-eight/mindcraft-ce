# Past Talk

A bot's conversation is summed up as it grows, so that it stays small. What the summary leaves out was gone for the bot: ask it
next week what you wanted built, or when your birthday is, and it had to guess. But every word is still on disk, in the bot's
own histories. With `past_talk` it can look there.

- [Turning It On or Off](#turning-it-on-or-off)
- [What It Does](#what-it-does)
- [How It Searches](#how-it-searches)
- [Known Limits](#known-limits)
- [For Developers](#for-developers)

## Turning It On or Off

It is **on by default**. To turn it off, in `settings.js`:

```javascript
"past_talk": false,
```

It makes no model call of its own and costs nothing until the model uses it.

## What It Does

The model has one more command, `!pastTalk(about)`, with a few words of what it was about:

```
!pastTalk("emeralds")

From earlier talk, the best match first. Things may have changed since.
[2 days ago]
You: Hello Steve!
Steve: keep my emeralds safe
You: I will. They go in the cellar.
```

Each passage is the turn that was found, with what was said right before and after it, in the words it was said in. An answer
has at most five passages and about 2,500 characters.

In Brain mode the Brain can ask it before it answers or hands out a job ([brain.md](brain.md)).

It is for talk. Blocks, chests and places are [world memory](world-memory.md)'s, and what the bot thinks of a player is kept
with the [people it knows](companions.md).

## How It Searches

By words, as a search engine does: a rare word counts for more than a common one, and a short turn for more than a long one
that has the same words. Capitals and plurals make no difference. Words that only say how something is asked ("what did you
say about") are left out. A question of three words or more has to match two of them, and what most turns have in them, such as
the name of the only player, finds nothing by itself.

It reads what players and other bots said and what the bot said. What the bot's commands answered is not searched: it was true
of that moment only. Nor are its commands, but for a whole sentence in one, such as a job it told of as done or a message to
another bot.

## Known Limits

- It finds words, not meanings: "house" doesn't find "hut". The answer tells the model to try other words.
- The bot's talk is kept per bot, not per world, so it may find talk from another world.
- The newest 300 histories are searched, one for each time the bot ran.
- What is still in the conversation, or was being summed up when the bot was stopped, is not in the histories yet.

## For Developers

All of it lives in `src/agent/past_talk/`:

| File | What it holds |
|---|---|
| `search.js` | Words, and the score of each turn (BM25). Pure |
| `talk.js` | Reads the talk in `bots/<name>/histories/`, each file again only when it has changed |
| `commands.js` | `!pastTalk` and what it answers |
| `install.js` | Sets the module up |

**Tests.** `tests/past_talk/*.test.js` need no server.
