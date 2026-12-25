# The MindServer page

The MindServer page (`http://localhost:8080` while Mindcraft runs) has a card for each bot. This page says what the
sections of a card show and what you can do from them. How to reach the page from another computer is in
[Online servers, MindServer and Docker](running.md#mindserver).

## Goals

Every goal the bot has, the most important first: how it stands, and with a target, how much of it is in the bot's
inventory. A goal's steps, its last notes and what it waits for are shown when it has them. The goal set with
`!goal` is in the list too. The last few finished goals are at the end.

## Activity

What the bot does, line by line as it happens: each tool its models call with what it was given, how long it took and
what it answered, what the Brain decided, what woke it, jobs and goals that ended, what was said to the bot and what it
said. A line is cut to two rows; click it to read the rest. The words beside the section's title are the last line.

The MindServer keeps the last 400 lines of each bot in memory, so they are there when you open the page later, and
after the bot has stopped. They go when Mindcraft is closed. API keys never show in them. The setting `live_log`
(on by default) turns it off for a bot.

While the run is recorded ([training traces](training-traces.md), on by default) each call has a thumb up and a thumb
down. What you give is written beside the trace, for teaching or scoring a model later. The bot is not told.

Under the lines is the end of the bot's `output.log`, everything its process has printed (`bots/<name>/output.log`).
