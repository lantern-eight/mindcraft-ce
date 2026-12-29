# Mindcraft CE docs

Mindcraft CE (Community Edition) runs Minecraft bots driven by large language models. Bots join a world like players, take goals in chat, and mine, craft, build, fight and cooperate. It builds on the original Mindcraft project with native tool calling, an optional Brain, Task and RP agent system, the Andy models and the Andy API.

These docs are published at [docs.mindcraft-ce.com/mindcraft-ce/](https://docs.mindcraft-ce.com/mindcraft-ce/). Edit them here in `docs/`, and see [CONTRIBUTING.md](../CONTRIBUTING.md) for guidelines.

## Start here

1. [Getting started](getting-started.md): Node.js, a Minecraft world and five commands.
2. [Models and providers](models.md): the default profile uses the free [Andy API](https://docs.mindcraft-ce.com/andy/); local Ollama and LM Studio work without any key.
3. [Bot profiles](profiles.md): profiles set the bot's name, models, prompts and examples.
4. [Configuration](configuration.md): `settings.js`, `keys.json` and the settings you will change most.
5. [Bedrock Edition](bedrock.md): playing Bedrock Edition, by one setting; what works and what doesn't yet.

## Going further

- [Commands](commands.md): how to call `!commands` in chat — arguments, quoting and where to find the list.
- [The agent system](agent-system.md): native tools, a supervising Brain, task models and decisions.
- [Companions and helpers](companions.md): who the bot is, whom it listens to, the people it knows, its diary and its own ideas. [Past talk](past-talk.md): looking up what was said before.
- [Shared projects](shared-projects.md): how several bots and players split a job, each with a part of its own.
- [Notes and goals](brain.md): what you tell the bot once and for all, and what it works toward.
- [Fair play](fair-play.md) and [perception](perception.md): limit the bot to what a survival player could see.
- [World memory](world-memory.md): remember seen blocks, chests, places and changes.
- [Route planning](route-planning.md), [corridors](corridors.md), [trips](trips.md), [exploring](explore.md), [finding players](finding-players.md), [stuck recovery](stuck-recovery.md) and [tool care](tool-care.md): how the bot finds its way.
- [Threat reflexes](threat-reflexes.md), [nights and deaths](nights-and-deaths.md) and [good-neighbor rules](good-neighbor.md): staying alive, getting through a night and past a death, and leaving other players' things alone.
- [Chest sorting](chest-sorting.md), [storing valuables](storing-valuables.md), [smelting](smelting.md), [farming](farming.md) and [building from a plan](building-plans.md): chores done the way a careful player does them.
- [Tool results](tool-results.md): what the model is told after each action, and what it can look up.
- [The failure log](failure-log.md): what your bots fail at most.
- [Run reports](run-reports.md): how a run went, where its time went, what killed the bot, and an alarm when it is in trouble.
- [Native vision](native-vision.md), [building with block states](block-state-tools.md) and [walking](walking-tool.md): opt-in observation and building tools.
- [Cartography](cartography.md) and [prompt caching](prompt-caching.md): optional map routing and request caching. [The short tool list](short-tool-list.md) makes each request cheaper.
- [The browser view](browser-view.md): a page that shows you what the bot sees.
- [Online servers, MindServer and Docker](running.md), and [the MindServer page](mindserver-page.md): what it shows, a bot's settings in sections, and what it can do.
- [Andy models](andy.md): open models built for Minecraft, to run locally.
- [The framework](framework.md): for contributors, how a module (fair play, world memory, the reflexes, the chores, one of your own) attaches to an agent.
- [The edition seam](edition-seam.md), [training traces](training-traces.md), [the gym](gym.md) and [how models have played in it](model-notes.md): for developers.

> [!TIP]
> Looking for AI players inside the real game client, with mods? That is [Mindcraft Unleashed](https://docs.mindcraft-ce.com/unleashed/).

## Get help

Check the [FAQ](FAQ.md) first, then ask on the [Discord](https://www.mindcraft-ce.com/discord). The source is on [GitHub](https://github.com/mindcraft-ce/mindcraft-ce).
