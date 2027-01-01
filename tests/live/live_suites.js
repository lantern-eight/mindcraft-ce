// SPDX-License-Identifier: CC0-1.0
// The live scripts that make up each edition's suite, as fleet.js --suite= runs them: a script added here is in
// every release's run.

// Every script here is one set of scenes that runs on either edition (stage.js): on a Java server by default, and
// on a Bedrock one with --edition=bedrock. The quickest and most basic come first, so a server that won't start
// or a broken sense shows up in a minute, before the long agent and reflex scenes. The perception bench, the
// fight arenas and the routing head-to-heads are left out: they measure rather than check, and run on their own.
// The gym measures a model too, but run as it is here, on its recorded replies, it checks itself and the
// training traces of a whole agent from end to end.
const BOTH_EDITIONS = ['smoke_scenarios', 'fairplay_perception_smoke', 'fairplay_scenarios', 'narrow_view_scenarios', 'look_first_scenarios',
    'memory_scenarios', 'sights_scenarios', 'navigator_scenarios', 'legs_scenarios', 'hazard_scenarios', 'lava_scenarios', 'travel_scenarios', 'explore_scenarios', 'locator_scenarios', 'turning_scenarios', 'edge_scenarios', 'mining_scenarios',
    'neighbor_scenarios', 'storage_scenarios', 'stow_scenarios', 'stash_scenarios', 'storage_agent_scenarios', 'smelting_scenarios', 'farming_scenarios', 'building_scenarios', 'danger_scenarios', 'mob_scenarios', 'threat_scenarios',
    'combat_scenarios', 'survival_scenarios', 'night_scenarios', 'bed_scenarios', 'bedtime_scenarios', 'villager_scenarios', 'skills_scenarios', 'agent_scenarios', 'run_log_scenarios', 'play_world_scenarios', 'live_settings_scenarios', 'server_away_scenarios', 'narration_scenarios', 'conversation_scenarios', 'companion_scenarios', 'order_scenarios', 'project_scenarios', 'crew_scenarios', 'team_scenarios', 'shared_chests_scenarios', 'page_scenarios', 'crafting_scenarios', 'pit_scenarios', 'ravine_scenarios', 'browser_view_scenarios', 'gym'];

// Each edition's suite. A script about something only one edition has goes in that edition's list alone.
export const JAVA_SCRIPTS = [...BOTH_EDITIONS, 'reflex_scenarios'];
export const BEDROCK_SCRIPTS = [...BOTH_EDITIONS];

export const SUITES = { java: JAVA_SCRIPTS, bedrock: BEDROCK_SCRIPTS };

// The scripts also run once with fair play off (MC_TEST_FAIR=off): what the bot does with every mob and block
// known to it, as a server with fair play turned off runs it. A scene that reads differently there says so
// itself (live_view.js, LIVE_FAIR). Run with the view `all`, which fair play off doesn't look through.
export const FAIR_OFF = ['combat_scenarios', 'mob_scenarios', 'survival_scenarios'];

// Fair play can see through a player's screen or all around (fov_degrees), and people run it both ways, so a
// release runs the scenes both ways (live_view.js reads MC_TEST_VIEW).
export const VIEWS = ['narrow', 'all'];

// About how many minutes each script takes on a fast machine, either view. fleet.js hands the longest out
// first, so that a long script started last doesn't keep a round going alone; once a round has run a script,
// its own times (kept in the round's file) take the place of these. Only an order, never a time limit.
export const TYPICAL_MINUTES = {
    smoke_scenarios: 0.6, fairplay_perception_smoke: 0.5, fairplay_scenarios: 1.4, narrow_view_scenarios: 1.2, look_first_scenarios: 2,
    memory_scenarios: 2.4, sights_scenarios: 8, navigator_scenarios: 3.2, legs_scenarios: 11, hazard_scenarios: 2, lava_scenarios: 5, travel_scenarios: 5,
    explore_scenarios: 4, locator_scenarios: 5, turning_scenarios: 1.8, edge_scenarios: 4, mining_scenarios: 1.8, neighbor_scenarios: 3.5, storage_scenarios: 2.8,
    stow_scenarios: 2.4, stash_scenarios: 4, storage_agent_scenarios: 0.8, smelting_scenarios: 14, farming_scenarios: 10, building_scenarios: 5, danger_scenarios: 1.5,
    mob_scenarios: 6.3, threat_scenarios: 6, reflex_scenarios: 2, combat_scenarios: 4.5, survival_scenarios: 5, night_scenarios: 16, bed_scenarios: 8, bedtime_scenarios: 9, villager_scenarios: 0.4, skills_scenarios: 5, agent_scenarios: 1.9, run_log_scenarios: 2, play_world_scenarios: 2,
    live_settings_scenarios: 2, server_away_scenarios: 7, narration_scenarios: 0.8, conversation_scenarios: 2.2, companion_scenarios: 1.1, order_scenarios: 1.5, project_scenarios: 6, crew_scenarios: 7, team_scenarios: 6, shared_chests_scenarios: 2, page_scenarios: 1.5, crafting_scenarios: 6, pit_scenarios: 6, ravine_scenarios: 6, browser_view_scenarios: 0.6, gym: 7,
};

// How much of a machine a script needs to itself, for the scripts that fail when other runs crowd the CPU:
// 'half' or 'all' of what the machine runs at once (its maxRuns in fleet.json), counted over both editions, so
// nothing else takes that share while it runs. Every script not named here takes one run's share. Named on
// evidence: a script that failed in a crowded round and passed when rerun on quiet machines.
//   danger_scenarios: the walk round a danger zone must keep 16 blocks off; a starved route search settles for
//     a nearer way. navigator_scenarios, neighbor_scenarios: the walk back must find the planks just built across
//     its way. legs_scenarios: the bot under ice must break through before its air runs out.
//     mob_scenarios: on Bedrock the shield must be up between the sound of a skeleton's shot and its arrow landing.
export const SIZES = {
    danger_scenarios: 'half', navigator_scenarios: 'half', legs_scenarios: 'half', neighbor_scenarios: 'half',
    mob_scenarios: 'half',
};

// What a bug that comes and goes shows itself in: each of these is run RISKY_RUNS times by fleet.js --risky, since
// a scene that fails a few times in twelve passes most single rounds. On evidence, like SIZES: a script or a route
// comes in when a failure there was missed by a round that ran it once, and says which.
export const RISKY_RUNS = 12;
export const RISKY = [
    { edition: 'bedrock', scene: 'neighbor_scenarios', why: 'the first block of a pillar set down right after digging one out under the bot' },
    { edition: 'bedrock', scene: 'legs_scenarios', why: 'jumps, drops and water at the edge of what a step allows, where a tick decides' },
    { edition: 'bedrock', scene: 'turning_scenarios', why: 'sharp turns at a run beside drops, and each turn takes its own line' },
    { edition: 'bedrock', scene: 'edge_scenarios', why: 'a landing on a lip slides a little farther on some ticks than on others, and a few of those go over' },
    { edition: 'bedrock', scene: 'ravine_scenarios', why: 'a route along narrow ledges over a deep ravine: a fall shows in one run of several' },
    { edition: 'bedrock', route: 'highland', why: 'a thousand blocks up and down high ground: a fall shows in one trip of several' },
];

// The game version before the current one is still played when a person names it, so --suite=java also plays a few
// scripts on it, once, with the narrow view: about six minutes of one slot over the layers a game version
// changes. Joining, seeing and placing; walking, round corners and over ledges; mining; a fight; and chests, through
// the whole agent. The current version's suites are where the rules themselves are checked.
export const OLDER_JAVA = {
    version: '26.3',
    scenes: [
        { scene: 'smoke_scenarios' }, { scene: 'turning_scenarios' }, { scene: 'mining_scenarios' },
        { scene: 'combat_scenarios', args: ['--only=on.a.ledge|small.slime'] }, { scene: 'storage_agent_scenarios' },
    ],
};
