const settings = {
    // Which Minecraft the server runs: "java" or "bedrock". This one setting switches editions: the server's
    // version and port below follow it while they are null.
    "minecraft_edition": "java",
    // null follows the edition: "26.4" on Java, "auto" on Bedrock. Or set it: "auto" for whatever the server
    // runs, a Java version such as "26.4", or a Bedrock one such as "1.26.70".
    "minecraft_version": null,
    "host": "localhost", // or "localhost", "your.ip.address.here"
    // null follows the edition: 55916 on Java, 19132 on Bedrock (its port unless it was changed). Or set it:
    // a Java server's port, or -1 to scan for open ports; a Bedrock server's port.
    "port": null,
    "auth": "offline", // or "microsoft"

    // the mindserver manages all agents and hosts the UI
    "mindserver_port": 8080,
    "auto_open_ui": false, // opens UI in browser on startup
    
    "base_profile": "assistant", // survival, assistant, creative, or god_mode
    "profiles": [
        "./andy.json",
        // "./profiles/gpt.json",
        // "./profiles/claude.json",
        // "./profiles/claude_code.json",
        // "./profiles/gemini.json",
        // "./profiles/llama.json",
        // "./profiles/qwen.json",
        // "./profiles/grok.json",
        // "./profiles/mistral.json",
        // "./profiles/deepseek.json",
        // "./profiles/mercury.json",
        // "./profiles/andy-4.2.json",

        // with more than one bot, call each by its name in chat, or /msg it (see "addressing")
        // individual profiles override values from the base profile
    ],

    // Share official Andy requests for training. Keyless requests are kept regardless of this setting.
    "andy_data_sharing": false,

    // Individual bot profiles override these defaults. Restart the app after changing settings.
    // Native tools let the model mine, craft and build through predefined actions.
    // Set false for the legacy !command response format; player-entered !commands still work.
    "use_function_calling": true,
    // true offers a job about 35 tools and a way to find and run the rest, in place of all of them (90 or so), which
    // more than halves what the tool list costs on every request. Small models may stumble over running a tool they
    // found. A job whose tools the Brain names gets those. See docs/short-tool-list.md.
    "short_tool_list": false,

    // Brain mode adds planning, goal tracking and supervision around the Task executor.
    // It still controls one Minecraft bot, but can make more AI requests. Requires native tools.
    // The Brain speaks in the bot's own voice (agent_mode). RP has another model reword each of its replies as well, one more
    // request for each; it does not control actions/narration.
    "use_brain_agent": false,
    "use_rp_agent": false,

    // Optional fixed models for Brain/Task/RP. Empty uses the profile's main "model".
    // These role overrides apply in Brain mode; the normal single-agent loop uses "model".
    "brain_model": "",
    "task_model": "",
    "rp_model": "",

    // Prompt formatting only: auto already selects XML templates for native tools.
    // "xml" also selects XML for legacy commands. Custom profile prompts take precedence.
    "prompt_format": "auto",

    // Progress updates: "all" = every tool, "periodic" = cadence below, "none" = no routine chatter.
    // Answers, questions, completion and important blockers remain visible in every mode.
    // Both cadence values apply ONLY to periodic mode: N completed tools OR T seconds of silence.
    "tool_narration": "periodic",
    "tool_narration_every": 3,
    "tool_narration_max_silence_seconds": 30,

    // Brain checks active work at this interval, and takes up a goal that no job is working on. With no goal it does not
    // poll when idle. 0 disables timed checks.
    "brain_check_in_seconds": 60,
    // Maximum wait for a native model response before the request is stopped.
    "request_timeout_seconds": 120,

    // Brain can choose a Task model from your configured list for each assigned task.
    // Requires Brain mode. This is separate from the decision service below.
    // Entries: {"id":"worker", "model":"ollama/your-model", "notes":"Routine gathering"}
    // Optional scores are your hints about capabilities, not measured benchmarks.
    // default_task_model is an entry ID used when Brain makes no selection; empty uses task_model.
    // Two more entry IDs, each empty for none, on native tools. fallback_model is asked once, with or without Brain
    // mode, when the model a request went to failed or didn't answer in time (not when it refused, or a usage limit is
    // reached). check_in_model answers the Brain's routine checks on a running job, for which a cheaper one will do.
    "model_selection": {
        "enabled": false,
        "default_task_model": "",
        "fallback_model": "",
        "check_in_model": "",
        "models": []
    },

    // Optional separate AI classifier for narrow questions, not a second planner.
    // With Brain OFF: only classifies player chat (addressed to bot? stop request?).
    // MindServer ADMIN messages bypass that filter, so UI-only use gets little benefit.
    // With Brain ON: also helps check task progress and goals, and can skip routine Brain checks.
    // Requires access/key for a supported decision endpoint; ordinary chat models are not substitutes.
    // Missing keys, errors or uncertain answers fall back to normal behavior. Plain "stop" needs no AI.
    "decisions": {
        "enabled": false,
        "provider": "openrouter", // typesafe, openrouter or openai; uses that provider's key
        "model": "", // empty uses the adapter's default decision model
        "timeout_ms": 4000, // give up and fall back after this wait
        "min_confidence": 0.6, // minimum confidence to accept a category such as done/blocked
        "min_probability": 0.85, // minimum probability to accept a yes/no judgment
        "chat_triage": true, // decide whether player chat is for the bot and recognize intent
        "task_status": true, // done/blocked/continue checks; used with Brain mode
        "goal_check": true // evidence-based goal checks; used with Brain mode
    },

    // Live log: each bot's card on the MindServer page shows what the bot does as it happens: the tools its models
    // call and what came of them, what the Brain decided, what woke it, what was said to it and what it said. The last
    // few hundred lines are kept, in memory alone. API keys never show in it. See docs/mindserver-page.md.
    "live_log": true,
    // Pause before each tool call: the bot's models wait for you to look at each call on the MindServer page, where you
    // run it, skip it, change it, or tell the bot something instead. Reflexes go on. It is a switch on the bot's card;
    // this is how it starts. Calls wait only while the page is open. See docs/mindserver-page.md.
    "pause_before_tools": false,

    // Training traces: every model request and reply, and what happened in the game around them, recorded under
    // training/<name>/ so that a run of the bot can later teach or score a model. Nothing is sent anywhere,
    // and API keys are never written; chat and names are recorded as they were. See docs/training-traces.md.
    "training": {
        "capture": true, // false records nothing
        "includeImages": true, // false leaves pictures out of the record
        "maxRunMb": 500, // a run stops recording when its folder reaches this size
        // Which model endpoints' replies may be used for training: { rule, provider, host, model, trainingUse }.
        // An endpoint no rule names is unknown, and a run with one is marked not usable.
        "rules": []
    },

    // Shared usage limits across model roles and decisions. null means no limit.
    // Daily/hourly usage survives restart; session usage resets. In-flight requests can cross a cap.
    // The bot says once when 80% of a limit is used, when one is reached and when it can go on, and then takes up the
    // work the limit cut short.
    // If a configured limit cannot be measured, further requests pause rather than assuming zero usage.
    "usage_budget": {
        "usd_per_session": null,
        "usd_per_day": null,
        "tokens_per_hour": null
    },
    // Optional USD rates when the provider reports tokens but no cost:
    // {"input_per_million":1, "output_per_million":2, "cached_input_per_million":0.5}
    // Add "cache_write_per_million" for a model that charges more to write its prompt cache (Claude: 1.25x
    // the input price, 2x with prompt_caching "1h"); writes cost plain input without it.
    // Use your model's actual rates; roster entries and decisions can have separate pricing.
    "model_pricing": null,
    // Claude reads the part of a request that repeats (tools, instructions, the conversation so far) from
    // its prompt cache, at a tenth of the input price or less. "5m" keeps a cached start 5 minutes from its
    // last use, "1h" an hour (twice the price to write, for a bot spoken to with long pauses), "off" sends no
    // cache markers. It goes for Claude through OpenRouter too. Other providers cache a repeated start by themselves.
    // See docs/prompt-caching.md.
    "prompt_caching": "5m",

    // Bounds for one native conversation/task loop, preventing endless attempts.
    "agent_max_steps": 50, // model turns
    "agent_max_tool_calls": 80,
    "max_tool_calls_per_response": 12,
    "log_level": "info",
    "log_module_levels": {},

    // Memory is saved automatically. true restores it on startup; false starts a fresh conversation.
    "load_memory": false,
    "init_message": "Respond with hello world and your name", // sends to all on spawn
    "only_chat_with": [], // users that the bots listen to and send general messages to. if empty it will chat publicly

    "speak": false,
    // allows all bots to speak through text-to-speech. 
    // specify speech model inside each profile with format: {provider}/{model}/{voice}.
    // if set to "system" it will use basic system text-to-speech. 
    // Works on windows and mac, but linux requires you to install the espeak package through your package manager eg: `apt install espeak` `pacman -S espeak`.

    "chat_ingame": true, // bot responses are shown in minecraft chat
    "language": "en", // translate to/from this language. Supports these language names: https://cloud.google.com/translate/docs/languages
    "max_ingame_chat_chars": 1000, // max number of characters allowed in a single in-game chat message (avoids being kicked for spam)
    "render_bot_view": false, // show bot's view in browser at localhost:3000, 3001...

    // Fair play: the bot may only know and do what a human survival player could.
    // "strict" = every rule on; "off" = stock Mindcraft; "custom" = strict, loosened by fair_play_custom.
    // Rules and defaults are listed in src/agent/fairplay/policy.js (STRICT_RULES).
    "fair_play": "strict",
    "fair_play_custom": {
        // "ores_through_walls": true,   // example: measure what x-ray is worth (needs a server without anti-xray)
    },
    // World memory: the bot remembers every block it has seen, chests and what was in them, places, the
    // ways it has walked, and notices when a place has changed. Trips to places it has been follow the way
    // it walked. Works with fair play on or off: it records only what was in view either way. false turns it
    // off. See docs/world-memory.md.
    "world_memory": true,
    // Chest sorting: adds !sortChests, which tidies the chests and barrels around the bot (part stacks
    // merged, each kind of item together, related kinds in the same chest). Works with fair play on or
    // off; false leaves the command out. See docs/chest-sorting.md.
    "chest_sorting": true,
    // Putting away and fetching: adds !putAway (what the bot carries goes into the chests where those
    // things belong, keeping what it needs) and !fetchItem (takes an item out of the chests it remembers
    // holding it). Uses only the bot's own, shared, and (when a player asks) players' chests. Needs
    // chest_sorting on, which keeps whose each chest is; false leaves the commands out. See
    // docs/chest-sorting.md.
    "store_and_fetch": true,
    // Shared chests: bots of this MindServer that play in one world take from and put into each other's chests. Each tells
    // the others, through the MindServer, of the chests it put down itself; a chest of a player's, or put down for one, is
    // never shared. Needs chest_sorting on, for each bot that is to share. See docs/chest-sorting.md.
    "share_chests": false,
    // Storing valuables: between two jobs the bot puts diamonds and other valuables away by itself, in a chest at its home
    // or, far from it, in one camp chest it comes back to. Before a trip from home it leaves behind what it need not carry.
    // With a player it asks first. Needs store_and_fetch on. false leaves it to the model. See docs/storing-valuables.md.
    "stash_valuables": true,
    // From how many on they are put away: gems (diamonds, emeralds, netherite), metals (6 iron, or 6 gold), dusts (lapis,
    // redstone). trip: how far from home a trip has to go, in blocks, for the bag to be emptied first. apart: how far
    // home and every chest have to be for a new camp chest to be put down.
    "stash_limits": { "gems": 1, "metals": 6, "dusts": 10, "trip": 48, "apart": 100 },
    // Threat reflexes: the bot backs off from a creeper about to explode, even in the middle of another
    // action, and deals with one that keeps following it. Works with fair play on or off; false leaves
    // the reflex out. See docs/threat-reflexes.md.
    "threat_reflexes": true,
    // Smelting: !smeltItem finds a furnace that isn't in use (or places the bot's own), loads it with the
    // fuel it needs, shuts it and comes back for what is done, as a player does. Works with fair play on or
    // off; false keeps Mindcraft's own. See docs/smelting.md.
    "smelting": true,
    // Exploring: adds !explore and !exploreFor, which walk into new ground on a heading kept from one call
    // to the next, round water and steep ground, and stop on seeing what was looked for. Works with fair play
    // on or off; false leaves the commands out. See docs/explore.md.
    "explore": true,
    // Finding players: the bot knows of players out of its view what a person does, by the locator bar and by the name
    // tags that show through walls: which way they are, roughly how far, and whether above or below. Going to a player,
    // following one and handing one something go by it. Works with fair play on or off; false leaves a player out of
    // view unknown. See docs/finding-players.md.
    "find_players": true,
    // Hand-overs: a bot that another bot of this MindServer brings something stands still for it, for 15 seconds at the most and
    // not in danger, and picks it up. Without it bots at work walk away from what they are handed. Nothing changes for people.
    // Works with fair play on or off. See docs/shared-projects.md.
    "hand_overs": true,
    // Where players look: when a player in view speaks to the bot, its models are told where they stand, which way they look,
    // and the block, mob or player they look at, so that "dig here" and "over there" mean something. A block is named only
    // when the bot has seen it. Works with fair play on or off. See docs/finding-players.md.
    "player_looks": true,
    // Farming: adds !tendField, which harvests the ripe crops of the field nearest the bot, replants them
    // and sows the empty farmland, and !markField, which says whose a field is. Works with fair play on or
    // off; false leaves the commands out. See docs/farming.md.
    "farming": true,
    // Building from a plan: adds !planBuilding, which writes a building down as a few boxes of blocks and says what it takes,
    // !buildPlan, which builds it a stretch at a time and goes on from what stands there, and !buildPlans. !planSchematic
    // makes a plan of a building you saved in the schematics folder, and !schematics lists those. Works with fair play on or
    // off; false leaves the commands out. See docs/building-plans.md.
    "build_plans": true,
    // Stuck recovery: a walk that isn't getting anywhere tries the next thing instead of the same thing. It
    // looks round, backs out and goes round, digs its way out through plain rock by hand when it is shut in
    // with no pickaxe, and then says where it is stuck and what would help. Works with fair play on or off;
    // false leaves walks as Mindcraft-CE has them. See docs/stuck-recovery.md.
    "stuck_recovery": true,
    // Tool care: a walk that digs its way uses a plain tool before an enchanted one, while the plain one is
    // no more than twice as slow, and never a tool's last few uses, so a route goes round what only a worn
    // tool could dig. Works with fair play on or off; false lets the pathfinder pick the fastest tool, as
    // Mindcraft-CE does. See docs/tool-care.md.
    "tool_care": true,
    // Trips: adds !goToXZ (a place on the map by x and z alone, ending on the ground there) and !goToXYZ, which
    // both say how the trip may get there: on foot only, digging but placing nothing, building but digging
    // nothing, or any. Every walk of the trip plans that way. Works with fair play on or off; false leaves the
    // commands out. See docs/trips.md.
    "trips": true,
    // Owner's notes: what you write in .md files under bots/notes/ is part of what the bot goes by, such as a server's
    // rules and commands, or what belongs to whom. bots/notes/<server>/ is for one server alone, bots/<name>/notes/ for one
    // bot. Changes are read while the bot runs. false leaves them out. See docs/brain.md.
    "owner_notes": true,
    // Goal keeping (Brain mode): the Brain can plan a goal in steps, note what it learned, and set a goal aside until
    // something comes (a player, an item, day, night, some minutes). A goal whose items are in the bag is closed without asking
    // a model. false leaves goals as Mindcraft-CE has them. See docs/brain.md.
    "goal_keeping": true,
    // Shared projects (Brain mode, two bots or more in one world): a list of what they do together, in parts that one of them
    // takes at a time, so that no work is done twice. People can take parts too, and the MindServer page shows it. A bot
    // that is alone has none of it. See docs/shared-projects.md.
    "shared_projects": true,
    // Look-ups for the Brain (Brain mode): it can ask what the bot remembers, its places, chests and recipes before it hands
    // out a job, instead of sending the Task to find out. false leaves it with its supervision tools. See docs/brain.md.
    "brain_lookups": true,
    // Past talk: adds !pastTalk, which looks up what was said before, in the bot's saved conversations, after it has left the
    // one the model has in front of it. It makes no model call. See docs/past-talk.md.
    "past_talk": true,
    // How things stand: with each request on native tools the model is told what is worth acting on, in a line each: a bag
    // nearly full, little food, no pickaxe or weapon, night about to fall, tools about to break, how far home is. Nothing when
    // nothing is. false leaves it out. See docs/brain.md.
    "situation": true,
    // What the bot noticed along the way, as with world_memory on: how many lines of it the Task and the Brain are each told at a
    // time, once, the rarest and nearest first. What is over that is named, and !recall has it. 0 for none. See docs/brain.md.
    "notes_per_call": 5,
    // What a death took. Once the bot is back, the model is told what it lost and where, how long fetching it takes and how long
    // it lies there, and what speaks against it: the drops would be gone first, a mob killed it there and it is night, or it
    // died there twice. It also remembers the bed it comes back at. No model calls of its own. See docs/nights-and-deaths.md.
    "death_recovery": true,
    // Getting through the night. !shelter shuts the bot in until morning (a pocket in a hillside, a pit with a lid, or walls), and
    // !goToBed also uses a bed it carries, and takes the bot's own bed along afterwards. A bot with goals of its own is told by
    // day that it has no bed. At nightfall in the open the model is told once, and when it decides nothing, or the
    // bot comes back from a death at night with nothing, the bot sleeps or shelters by itself. See docs/nights-and-deaths.md.
    "nights": true,
    // To bed by itself. With a bed in its bag, or one it knows within 48 blocks, the bot is in it as the night falls, without asking a
    // model: slept through, a night is over in seconds. Not in the middle of what a player asked for, nor with a hostile mob
    // near. With others in the world it goes too, and after a night that wasn't skipped for it, it leaves three nights to them. Needs
    // nights. false: it goes to bed when it is told to, or when nobody decides. See docs/nights-and-deaths.md.
    "sleep_by_itself": true,
    // Safety the model switches off comes back on. When the model turns off a mode that keeps the bot alive (mobs, creepers, lava,
    // drowning, nights and the like), it is on again once that job is done, once the bot dies, or after 5 minutes. What a player
    // switches stays as they set it. false leaves a mode off until someone turns it on. See docs/threat-reflexes.md.
    "safety_back": true,
    // Standing up for the people around. A companion or a helper (agent_mode) that sees a mob go for a player takes it on, up to
    // 14 blocks off, by the rules it has for its own fights: what its gear and its health allow, the standing orders, and whom
    // good neighbor leaves alone. Needs threat_reflexes. false: it fights only what has come for itself. See docs/companions.md.
    "defend_friends": true,
    // What kind of bot this is. "companion": a player with a life of its own, who talks in its own voice, gets to know people,
    // keeps a diary and has ideas of its own when idle. "helper": does what it is asked, at once and in few words, and starts nothing
    // by itself. false: neither, as in Mindcraft-CE. A profile's "agent_mode" wins, so one bot can be a helper among companions.
    // The profile's personality, speech_examples and chattiness say who it is. See docs/companions.md.
    "agent_mode": "companion",
    // Addressing: whom a line of open chat is for. Talk between other players is overheard and not answered, and with several bots
    // the one that is called, was just talked with or stands nearest answers. false: every line is taken as said to the bot, and
    // none with other bots about. See docs/companions.md.
    "addressing": true,
    // People (a companion's): the bot gets to know who it plays with. What someone gave it, or did to it, and how long it has known
    // them make them a stranger, a friend or someone to be wary of, and it can note facts about them. It shows in how it
    // talks, never in what it may take or break. Kept in bots/<name>/people.json. See docs/companions.md.
    "people": true,
    // Diary (a companion's): what happened is written down as it happens, and at dawn of the game's next day one request to a
    // model (rp_model) writes the day up, if it was worth it. The entries come to mind where they happened and with whom, and
    // the bot can look in them. One for each world, in bots/<name>/diary/, with a diary.md to read. See docs/companions.md.
    "diary": true,
    // Wishes (a companion's, in Brain mode): with nothing asked of it for a while and no goal open, the Brain is given a few things
    // it might like to do, from the people near, its diary, places it was told of, what it could not finish. The first after two
    // minutes, then less and less often, at most every twenty; with no player on the server every half hour. A profile's
    // "initiative" ("low", "normal", "high") sets the pace. Never after a player's stop, until someone asks for something again.
    // Each is a request to the Brain's model. See docs/companions.md.
    "wishes": true,
    // Own time (a companion's, with wishes on): after so many minutes of work a companion with goals of its own gets one turn at
    // something it likes (its profile's "likes"), then goes back. Only by day, safe and fed, and never while a person waits for
    // something it was asked. It is told of it as a job ends, with the request that comes then anyway. 0 is never.
    "own_time_minutes": 40,
    // Quick actions (Brain mode): the Brain carries out a short order itself ("come here", "give me some bread", "go to bed"), as
    // one to four of the bot's own commands, instead of handing it to the Task. Such an order takes one request. false has the
    // Task do everything. See docs/companions.md.
    "quick_actions": true,
    // Corridors: a walk to somewhere far off is planned twice, as a person crosses country, with fair play on or off.
    // A coarse map of what the bot has seen, walked and tried picks the corridor, and the walk goes along it
    // a short leg at a time, going round what failed. It stops and hands the trip back, saying why, when the
    // bot gets hurt or hungry, night falls far from the goal, the way turns out much longer than it looked, or
    // someone comes near. false walks it a stretch at a time toward the goal instead (with fair play off, as stock
    // Mindcraft-CE does). corridors_custom turns
    // parts of it off: "heights": false (the ground it has seen, from world memory), "far_view": false (the
    // skyline seen from far off) or "hand_back": false (walk on whatever changes). See docs/corridors.md.
    "corridors": true,
    "corridors_custom": {},
    // Bag changes: under an action's result the model reads what that action changed in the bag, as in
    // [Bag: +3 raw_iron, -1 coal], or that nothing did. false leaves the line out. See docs/tool-results.md.
    "bag_changes": true,
    // Failure log: counts what the bot fails at (the tool, why, and the item or block), and which failures ended a job, in
    // bots/<name>/failures.json, for you to read: `npm run failures`. No model is told of it or asked. false keeps no
    // count. See docs/failure-log.md.
    "failure_log": true,
    // Run log: how a run goes, written into its training trace (`training` above, which has to be on): how the bot stands
    // every ten seconds and what its time went on, the last half minute before each death and what it took, and an alarm
    // when it is trapped, keeps dying, can't ask its models or has stopped doing anything. `npm run scorecard` makes a page
    // of it. No model is told of it or asked. false writes none of it. See docs/run-reports.md.
    "run_log": true,
    // Good-neighbor rules: protect_builds keeps the bot from breaking what other players built; protected_areas
    // lists places where it breaks nothing, each { name, min, max } or { name, x, z, radius }; players mark more
    // in the game by typing !protectArea <name> <radius>, and routes go round them when that is short. protect_players
    // keeps it from attacking other players; protect_animals from attacking mobs that are plainly someone's (with
    // a name tag, tamed, on a lead, fenced in) and young animals. Lava, fire and TNT are kept away from whatever
    // those protect. protect_chests (with chest_sorting on): on its own idea the bot takes from and puts into only
    // its own, shared and loot chests, whatever opens the chest. close_gates: a gate or door the bot opened to walk
    // through is shut behind it. break_out: a bot shut in on every side with no other way out breaks as few blocks as get
    // it out, whoever placed them, and says which; false lets it break only its own and other bots'. Works with fair play on or off. See docs/good-neighbor.md.
    "good_neighbor": { "protect_builds": true, "protect_chests": true, "protect_animals": true, "protect_players": true, "close_gates": true, "break_out": true, "protected_areas": [] },

    // Modules of your own, by name, set up after the built-in ones in the order listed. Each name is looked for
    // in the extra_modules/ folder at the repository's root (not committed): extra_modules/<name>/index.js or
    // extra_modules/<name>.js. Names only, never paths. See docs/framework.md.
    "extra_modules": [],

    // Allows generated executable code (newAction/executeCode/augments) with host access.
    // Ordinary mining, crafting and building tools work while this is false.
    "allow_insecure_coding": false,
    "allow_vision": false, // allows vision model to interpret screenshots as inputs
    "building_tools": false, // enable building inspection, explicit block states and non-destructive walking
    "native_vision": false, // enable native tool image input when vision is allowed
    "max_context_building_inspections": 2, // full recent building snapshots attached per active tool request (0-20); profiles may override
    "max_context_images": 4, // maximum recent images per tool conversation (0-8); also controls screenshot retention
    "vision_image_width": 800, // screenshot width in pixels
    "vision_image_height": 512, // screenshot height in pixels
    "vision_image_quality": 85, // JPEG quality (1-100)
    "blocked_actions" : [], // commands to disable and remove from docs. Ex: ["!setMode"]
    "code_timeout_mins": 10, // minutes generated code is allowed to run. -1 for no timeout
    "relevant_docs_count": 5, // number of relevant code function docs to select for prompting. -1 for all

    "max_messages": 15, // max number of messages to keep in context
    "max_memory_chars": 4000, // length the agent is asked to keep its memory summary under. it is cut off at 1.5 times this
    "num_examples": 2, // number of examples to give to the model
    "max_commands": -1, // max number of commands that can be used in consecutive responses. -1 for no limit
    "show_command_syntax": "full", // "full", "shortened", or "none"
    "narrate_behavior": true, // chat simple automatic actions ('Picking up item!')
    "chat_bot_messages": true, // publicly chat messages to other bots

    "listen_cooldown": 1000, // ms to wait after a player's message before answering, so messages sent in a row are answered together. 0 to answer each at once
    "bot_view_distance": 8, // chunks around a bot that it asks the server for (the server's view-distance caps it). 0 for mineflayer's default, 12
    "spawn_timeout": 30, // num seconds allowed for the bot to spawn before throwing error. Increase when spawning takes a while.
    "block_place_delay": 0, // delay between placing blocks (ms) if using newAction. helps avoid bot being kicked by anti-cheat mechanisms on servers.
    "restrict_to_inventory": false, // in cheat or creative mode, place only blocks the bot carries, as in survival. profiles can override

    // Optional Cartography map service (https://github.com/milkucha/cartography-service).
    // Off by default. The bot forwards chunks it loads and can read a short terrain summary into
    // its prompt; only the Overworld is mapped. Profiles can override every value below except those
    // marked settings.js only.
    "cartography_enabled": false,
    "cartography_service_url": "", // empty uses CARTOGRAPHY_SERVICE_URL, then http://127.0.0.1:8090
    "cartography_token": "", // bearer token for the service, if it needs one
    "topography_perception": true, // add the TOPOGRAPHY block to prompts
    "topography_seen_only": true, // tell the service which chunks this bot has seen
    "topography_feed": "bot", // "bot" forwards loaded chunks; "off" disables the feed
    "topography_debug": false,
    "topography_far_line": true,
    "topography_routing": true, // route far go-to targets over the map (needs cartography_enabled)
    "topography_handback": {}, // change when a long walk hands back, along corridors or routed over the map, e.g. { "lowHealth": 4, "playerNear": null }; null or false turns a check off
    "topography_max_chars": 1200, // settings.js only
    "topography_render_chunks": 16, // settings.js only
    "topography_perception_materials": false, // settings.js only
    "topography_perception_timeout_ms": 1500, // settings.js only

    "log_all_prompts": false, // log ALL prompts to file
};

export default settings;
