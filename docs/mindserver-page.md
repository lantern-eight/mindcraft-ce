# The MindServer page

The MindServer page (`http://localhost:8080` while Mindcraft runs) has a card for each bot. This page says what the
sections of a card show and what you can do from them. How to reach the page from another computer is in
[Online servers, MindServer and Docker](running.md#mindserver).

## Goals

Every goal the bot has, the most important first: how it stands, and with a target, how much of it is in the bot's
inventory. A goal's steps, its last notes and what it waits for are shown when it has them. The goal set with
`!goal` is in the list too. The last few finished goals are at the end.

## Usage

What the bot's models have cost today and in this run, and the tokens of the last hour, each beside its limit when it
has one. The costs are those the provider gives, or worked out from `model_pricing`.

The limits (`usage_budget` in the settings) can be changed here while the bot runs, and hold from its next request on: a
bot that stopped at a limit goes on once it is raised. Leave a field empty for no limit. What you set is kept when the
bot restarts, and with a saved session; `settings.js` itself is not changed.

## Activity

What the bot does, line by line as it happens: each tool its models call with what it was given, how long it took and
what it answered, what the Brain decided, what woke it, jobs and goals that ended, what was said to the bot and what it
said. A line is cut to two rows; click it to read the rest. The words beside the section's title are the last line.

The MindServer keeps the last 400 lines of each bot in memory, so they are there when you open the page later, and
after the bot has stopped. They go when Mindcraft is closed. API keys never show in them. The setting `live_log`
(on by default) turns it off for a bot.

Under the lines is the end of the bot's `output.log`, everything its process has printed (`bots/<name>/output.log`).

### Looking at each tool call before it is made

**Ask me before each tool call**, at the top of the section, makes the bot's models wait for you. Each call then shows
at the top of the card:

- **Run** carries it out.
- **Skip** doesn't, and tells the bot not to try it again.
- **Change…** lets you edit what the call is given before it runs. The bot is told what you changed.
- **Tell it…** gives the bot your words in place of a result: "not that hill, the one behind the house".

Only what the models ask for waits, the Brain's jobs and goals included. The bot's reflexes go on, so it still eats,
fights back and keeps out of lava. A stop, or a new job in the place of the one the call belongs to, ends the wait, and
the call is not made. When no page has been open for 15 seconds, calls stop waiting and are carried out. The switch
goes back to `pause_before_tools` in the bot's settings (off by default) when the bot restarts.

### Marking a call good or bad

While the run is recorded ([training traces](training-traces.md), on by default) each call has a thumb up and a thumb
down. What you give is written beside the trace, for teaching or scoring a model later. The bot is not told.
