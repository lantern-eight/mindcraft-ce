# Configuration

Mindcraft CE reads two files from the install directory:

| File | Holds |
| :--- | :--- |
| `settings.js` | Where to connect, which profiles to load, and global behaviour |
| `keys.json` | Provider credentials (copied from `keys.example.json`; never commit it) |

## Connect to a world

```javascript title="settings.js"
"minecraft_edition": "java", // or "bedrock"
"minecraft_version": null,   // follows the edition, or a version like "1.21.11", a Bedrock one like "1.26.70", or "auto"
"host": "localhost",         // or a server address
"port": null,                // follows the edition, or the server's: a LAN world shows its port in chat when you open it
"auth": "offline",           // "microsoft" for online servers, see Running
```

`minecraft_edition` alone switches a setup from one edition to the other. While the version and the port are `null`, they
follow it:

| | `"java"` | `"bedrock"` |
| :--- | :--- | :--- |
| `minecraft_version` | `"26.4"` | `"auto"`, the server's own |
| `port` | 55916 | 19132 |

A value you set is used as it is, so a version of one edition doesn't work with the other. `"auto"` takes the server's
version, and a `port` of `-1` looks for a LAN world (Java Edition). See [Bedrock Edition](bedrock.md) for what differs there.

It is the same on the MindServer page. A new agent there plays the first agent's edition, or the one in `settings.js`
when there is none, and an empty version or port follows the edition; the field shows what that gives. Changing an
agent's edition in its settings is enough to switch it: a version or port of the old edition is emptied.

A Java server on a version the bot can't speak is refused, with the version in the message: the agent isn't started.
One from your `profiles` is on the MindServer page all the same, stopped: **Connect** on its card tries again, once the
server or the agent's settings have changed, and says there why it doesn't come.

## Choose profiles

```javascript title="settings.js"
"profiles": ["./andy.json"],   // one bot per profile
```

You can also pass profiles on the command line, which overrides `settings.js`:

```bash
node main.js --profiles ./andy.json ./profiles/claude.json
```

## Agent system settings

The agent system adds a few global switches; individual profiles can override them. See [the agent system](agent-system.md) for details.

| Setting | Default | Purpose |
| :--- | :--- | :--- |
| `use_function_calling` | `true` | Native tool calling; `false` uses the legacy text-command agent |
| `use_brain_agent` | `false` | A supervising Brain, a Task executor and optional RP replies |
| `use_rp_agent` | `false` | In Brain mode, have a second model reword each reply. The Brain speaks in the bot's own voice without it |
| `decisions.enabled` | `false` | A fast classifier for chat triage and progress checks |
| `model_selection.enabled` | `false` | Let the Brain pick a Task model per task |
| `tool_narration` | `periodic` | How often the bot narrates its work: `all`, `periodic` or `none` |
| `load_memory` | `false` | Restore saved conversation and state at startup |
| `allow_insecure_coding` | `false` | Allow generated executable code; run in [Docker](running.md#docker) if you enable it |

## Feature settings

Most of these can be overridden per profile in a bot profile. On the MindServer page they are [in sections](mindserver-page.md#a-bots-settings), some with one switch for a whole set of features.

| Setting | Default | Purpose |
| :--- | :--- | :--- |
| `agent_mode` | `"companion"` | What kind of bot it is: `companion`, with a life of its own, `helper`, which only does what it is asked, or `false`. See [Companions and helpers](companions.md) |
| `addressing` | `true` | Answer what is said to the bot and only overhear the rest. See [Whom it listens to](companions.md#whom-it-listens-to) |
| `people`, `diary`, `wishes` | `true` | What a companion remembers of people and of its days, and does with free time. The diary and the wishes ask a model now and then. See [Companions and helpers](companions.md) |
| `own_time_minutes` | `40` | After so many minutes of work, with nobody waiting for it, a companion gets one turn at something it likes. `0` for never. See [Time of its own](companions.md#time-of-its-own) |
| `shared_projects` | `true` | In Brain mode, bots in one world share a list of what they do together, and each takes a part. See [Shared projects](shared-projects.md) |
| `share_chests` | `false` | Bots in one world use each other's chests, those each put down itself. See [Chests of bots that play together](chest-sorting.md#chests-of-bots-that-play-together) |
| `quick_actions` | `true` | In Brain mode, the Brain carries out short orders itself. See [Short orders](companions.md#short-orders) |
| `fair_play` | `"strict"` | Restrict searches to what the bot can see: `strict`, `custom` or `off`. See [Fair play](fair-play.md) and [Perception](perception.md) |
| `world_memory` | `true` | Remember seen blocks, chests, places and changes. See [World memory](world-memory.md) |
| `notes_per_call` | `5` | How many lines of what it noticed along the way each of its models is told at a time. See [In passing](brain.md#in-passing) |
| `allow_vision` | `false` | Give the agent a camera: `!lookAtPlayer` and `!lookAtPosition`, whose screenshots the vision model interprets. Off, the agent has neither command. Off too while fair play limits sight |
| `native_vision` | `false` | Enable native vision tools while `allow_vision` is on. See [Native vision and building tools](native-vision.md) |
| `building_tools` | `false` | Building and block-state inspection, explicit block-state placement and non-destructive walking. See [Block states](block-state-tools.md) and [Walking tool](walking-tool.md) |
| `cartography_enabled` | `false` | Enable the optional Cartography map service. See [Cartography](cartography.md) |
| `prompt_caching` | `"5m"` | Claude prompt cache lifetime: `5m`, `1h` or `off`. See [Prompt caching](prompt-caching.md) |
| `andy_data_sharing` | `false` | Share official Andy requests and replies for training; keyless requests are kept regardless |
| `live_log` | `true` | Show what a bot does on its card of the MindServer page, as it happens. See [The MindServer page](mindserver-page.md#activity) |
| `pause_before_tools` | `false` | Start with each tool call waiting for you on the MindServer page. See [The MindServer page](mindserver-page.md#looking-at-each-tool-call-before-it-is-made) |
| `restrict_to_inventory` | `false` | In cheat or creative mode, place only blocks the bot carries, as in survival, instead of making them out of nothing |
| `extra_modules` | `[]` | Modules of your own to set up after the built-in ones, by name, from the uncommitted `extra_modules/` folder. Not per profile. See [The framework](framework.md) |

What keeps a bot alive and gets its chores done is on by default, one setting each: threat reflexes, nights, deaths, stuck recovery, tool care, chests, smelting, farming, building, exploring and more. The table [in the README](../README.md) says what each does and what turns it off.

Talking to a bot with `!commands`? See [Commands](commands.md) for how to call them.
