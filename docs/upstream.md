# Offered Upstream

Fixes this fork has made to Mindcraft-CE's code and offered back. Each one is already on `main`, unless its line
says otherwise, so this fork doesn't wait on them. When one is merged upstream, the next merge of Mindcraft-CE's code
brings a change this fork already has, and goes in cleanly. Each pull request says why the fix is needed and how it was tested.

How a fix is made and offered is in [AGENTS.md](../AGENTS.md), "Fixes to Inherited Code".

*On Mindcraft-CE's `develop` through `3870f98f`.* A line is removed once its fix is merged
upstream. A fix that is declined stays on `main`, and its line says so.

## Mindcraft-CE

Pull requests to [mindcraft-ce/mindcraft-ce](https://github.com/mindcraft-ce/mindcraft-ce), on `develop`, the
branch this fork is built on. Each fix comes from a `fix/...` branch of this repository, cut from `develop`, so
it holds the fix and nothing else.

| Pull request | Fix |
|---|---|
| [#301](https://github.com/mindcraft-ce/mindcraft-ce/pull/301) | A mob the bot saw lying dead counts as killed, whichever way it looked a moment before and after |
| [#302](https://github.com/mindcraft-ce/mindcraft-ce/pull/302) | A note of a death goes before the Brain's calls that are still open, not between a call and its result, which Anthropic's API refuses for good |
| [#303](https://github.com/mindcraft-ce/mindcraft-ce/pull/303) | With `speak` on, a bot that has `only_chat_with` set speaks aloud too |
| [#304](https://github.com/mindcraft-ce/mindcraft-ce/pull/304) | A retry of a tool made by `generateAugment` is told what was wrong with the try before, and a request for code that took too long is tried again |
| [#305](https://github.com/mindcraft-ce/mindcraft-ce/pull/305) | `generateAugment` says that its tool lasts until the bot restarts, not that it is saved |
| [#306](https://github.com/mindcraft-ce/mindcraft-ce/pull/306) | A craft whose result has no room in the bag fails and says so, instead of throwing the result on the ground |
| [#307](https://github.com/mindcraft-ce/mindcraft-ce/pull/307) | In Brain mode the bot is asked what to do next after a death |
| [#308](https://github.com/mindcraft-ce/mindcraft-ce/pull/308) | A call that keeps failing in the same words ends the job, also when the bot moved a step in between |
| [#309](https://github.com/mindcraft-ce/mindcraft-ce/pull/309) | A Brain that could not be asked after a job is asked again, a few times over some minutes |
| [#310](https://github.com/mindcraft-ce/mindcraft-ce/pull/310) | The calls of a Brain's reply that is dropped get a result, so that later requests are not refused |
| [#311](https://github.com/mindcraft-ce/mindcraft-ce/pull/311) | A request that gave no usage figures no longer makes a budget refuse every later one |
| [#312](https://github.com/mindcraft-ce/mindcraft-ce/pull/312) | A usage file that can't be written no longer loses the model's reply |
| [#313](https://github.com/mindcraft-ce/mindcraft-ce/pull/313) | On native tools the model is asked again after an empty, cut off or unreadable reply |
| [#314](https://github.com/mindcraft-ce/mindcraft-ce/pull/314) | On native tools a conversation too long for the model is sent without its older half |
| [#315](https://github.com/mindcraft-ce/mindcraft-ce/pull/315) | A picture request that failed is told as a failed look, not as what is in the picture |
| [#316](https://github.com/mindcraft-ce/mindcraft-ce/pull/316) | A profile's `params` are sent on OpenRouter |
| [#319](https://github.com/mindcraft-ce/mindcraft-ce/pull/319) | A parameter left out of a native tool call is its default, so that "follow me" goes on after an interruption |
| [#320](https://github.com/mindcraft-ce/mindcraft-ce/pull/320) | `"embedding": false` in a profile stays false in the page's create and settings dialogs |
| [#321](https://github.com/mindcraft-ce/mindcraft-ce/pull/321) | A block is not placed in a spot the bot stands in the far side of, or is still dropping into |
| [#322](https://github.com/mindcraft-ce/mindcraft-ce/pull/322) | A bot started at its usage limit uses its embedding model again once the limit lifts |
| [#323](https://github.com/mindcraft-ce/mindcraft-ce/pull/323) | A goal set again under the name of a finished one can be completed |
| [#324](https://github.com/mindcraft-ce/mindcraft-ce/pull/324) | The death of a player whose name begins with the bot's is not taken for the bot's own |
| [#325](https://github.com/mindcraft-ce/mindcraft-ce/pull/325) | A busy bot at its usage limit goes on when another bot speaks to it |
| [#326](https://github.com/mindcraft-ce/mindcraft-ce/pull/326) | The MindServer page as this fork has it, with settings that change while a bot plays and the browser view. A feature, not a fix |
| [#327](https://github.com/mindcraft-ce/mindcraft-ce/pull/327) | A website open in the browser can't connect to the MindServer and control the bots |
| [#328](https://github.com/mindcraft-ce/mindcraft-ce/pull/328) | A restart starts a bot whose process is gone, instead of only saying that it is done |
| [#329](https://github.com/mindcraft-ce/mindcraft-ce/pull/329) | A bot whose Minecraft server is away goes on trying for an hour, not half a minute |
| [#330](https://github.com/mindcraft-ce/mindcraft-ce/pull/330) | A profile's `params` are sent on vLLM and Hyperbolic |
| [#331](https://github.com/mindcraft-ce/mindcraft-ce/pull/331) | GPT-6 is sent no stop sequence, which it refuses |
| [#332](https://github.com/mindcraft-ce/mindcraft-ce/pull/332) | Native tools on OpenAI go to its responses endpoint, where its models take tools and reason too |
| [#333](https://github.com/mindcraft-ce/mindcraft-ce/pull/333) | The account's e-mail address is taken out of what a bot on `claude-code` says |
| [#334](https://github.com/mindcraft-ce/mindcraft-ce/pull/334) | The chest commands move as many as they are asked to, say what had no room, and end when the walk to the chest failed |
| [#335](https://github.com/mindcraft-ce/mindcraft-ce/pull/335) | What is missing for a craft, and a crafting plan, go by the recipe the bot is closest to, not by oak |
| [#336](https://github.com/mindcraft-ce/mindcraft-ce/pull/336) | A note that a job didn't get to read goes back to the Brain, not to the next job |
| [#337](https://github.com/mindcraft-ce/mindcraft-ce/pull/337) | On text commands, a command that is only named gives way to the call after it |
| [#338](https://github.com/mindcraft-ce/mindcraft-ce/pull/338) | On text commands, an answer whose commands get nowhere ends |
| [#339](https://github.com/mindcraft-ce/mindcraft-ce/pull/339) | After a walk that failed, what the same reply was to do there is not done where the bot stands |

## Libraries

Fixes to the libraries are made and tracked in this fork's library forks: each fork's `FORK.md` lists every
change it carries, its pull request upstream and that pull request's state. How the forks are kept is in
[library-forks.md](library-forks.md), and which are pinned in
[core-hooks.md](core-hooks.md#dependencies-pinned-to-a-branch).

| Library | Its offers |
|---|---|
| mineflayer, its 26.4 branch (VolmitSoftware/mineflayer), and the Bedrock adapter (Pix3lPirat3/mineflayer) | [FORK.md](https://github.com/lantern-eight/mineflayer/blob/integration/FORK.md) |
| mineflayer-pathfinder | [FORK.md](https://github.com/lantern-eight/mineflayer-pathfinder/blob/integration/FORK.md) |
| minecraft-protocol's 26.4 branch (VolmitSoftware/node-minecraft-protocol) | [FORK.md](https://github.com/lantern-eight/node-minecraft-protocol/blob/integration/FORK.md) |
| minecraft-data | [FORK.md](https://github.com/lantern-eight/minecraft-data/blob/integration/FORK.md) |
| prismarine-physics, and the Bedrock physics (Pix3lPirat3/prismarine-physics) | [FORK.md](https://github.com/lantern-eight/prismarine-physics/blob/integration/FORK.md) |
| prismarine-block | [FORK.md](https://github.com/lantern-eight/prismarine-block/blob/integration/FORK.md) |
| prismarine-chunk's Bedrock branch (Pix3lPirat3/prismarine-chunk) | [FORK.md](https://github.com/lantern-eight/prismarine-chunk/blob/integration/FORK.md) |
| prismarine-registry's Bedrock branch (mc-zuri/prismarine-registry) | [FORK.md](https://github.com/lantern-eight/prismarine-registry/blob/integration/FORK.md) |
| bedrock-protocol | [FORK.md](https://github.com/lantern-eight/bedrock-protocol/blob/integration/FORK.md) |

One library this fork doesn't use has a report of its own: [nxg-org/mineflayer-util-plugin#109](https://github.com/nxg-org/mineflayer-util-plugin/pull/109),
version checks don't throw on a Bedrock registry. A report only: the library is GPL-3.0, so nothing from it is
used here.

### The Bedrock Adapter: Found, Not Offered

Shapes in the adapter that differ from mineflayer on Java, each put right in
`src/agent/bedrock/java_shapes.js`:

- `bot.openContainer` returns nothing where Java returns the window.
- `recipesFor` and `recipesAll` return the adapter's own recipe shape, not prismarine-recipe's.
- A click that changes a block needs the world's update before the next click on it; Java code doesn't wait.
