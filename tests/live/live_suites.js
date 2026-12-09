// SPDX-License-Identifier: CC0-1.0
// The live scripts that make up each edition's suite, as fleet.js --suite= runs them: a script added here is in
// every release's run.

// The quickest and most basic first, so a server that won't start or a broken sense shows up in a minute,
// before the long agent and reflex scenes. The perception bench and the fight arenas are left out: they
// measure rather than check, and run on their own.
export const JAVA_SCRIPTS = ['smoke_scenarios', 'fairplay_perception_smoke', 'fairplay_scenarios', 'narrow_view_scenarios', 'look_first_scenarios',
    'memory_scenarios', 'navigator_scenarios', 'legs_scenarios', 'hazard_scenarios', 'travel_scenarios', 'explore_scenarios', 'turning_scenarios', 'mining_scenarios',
    'neighbor_scenarios', 'storage_scenarios', 'stow_scenarios', 'storage_agent_scenarios', 'smelting_scenarios', 'farming_scenarios', 'danger_scenarios', 'mob_scenarios', 'threat_scenarios',
    'survival_scenarios', 'villager_scenarios', 'skills_scenarios', 'agent_scenarios', 'narration_scenarios', 'crafting_scenarios'];

// The quickest first: if the bot can't join or the console doesn't answer, the smoke test says so in half a
// minute, before the skills walk spends minutes on it. The fight arena and the routing head-to-head are
// left out: they measure rather than check. A script in both lists is one set of scenes that runs on either
// edition (stage.js).
export const BEDROCK_SCRIPTS = ['smoke_scenarios', 'bedrock_perception', 'narrow_view_scenarios', 'look_first_scenarios',
    'bedrock_memory', 'bedrock_memory_scenarios', 'navigator_scenarios', 'legs_scenarios', 'bedrock_hazards', 'travel_scenarios',
    'explore_scenarios', 'turning_scenarios', 'mining_scenarios', 'bedrock_fair_play', 'bedrock_storage', 'bedrock_stow', 'bedrock_smelting',
    'bedrock_farming', 'bedrock_neighbor', 'danger_scenarios', 'bedrock_threats', 'survival_scenarios', 'villager_scenarios', 'skills_scenarios', 'crafting_scenarios',
    'storage_agent_scenarios', 'agent_scenarios'];

export const SUITES = { java: JAVA_SCRIPTS, bedrock: BEDROCK_SCRIPTS };

// Fair play can see through a player's screen or all around (fov_degrees), and people run it both ways, so a
// release runs the scenes both ways (live_view.js reads MC_TEST_VIEW).
export const VIEWS = ['narrow', 'all'];

// About how many minutes each script takes on a fast machine, either view. fleet.js hands the longest out
// first, so that a long script started last doesn't keep a round going alone; once a round has run a script,
// its own times (kept in the round's file) take the place of these. Only an order, never a time limit.
export const TYPICAL_MINUTES = {
    fairplay_perception_smoke: 0.5, fairplay_scenarios: 1, narrow_view_scenarios: 1.2, look_first_scenarios: 2,
    memory_scenarios: 2, navigator_scenarios: 3.2, legs_scenarios: 5.5, hazard_scenarios: 1.6, travel_scenarios: 1,
    explore_scenarios: 4, turning_scenarios: 1.8, mining_scenarios: 1.8, neighbor_scenarios: 1.3, storage_scenarios: 1.5,
    stow_scenarios: 1.5, storage_agent_scenarios: 0.8, smelting_scenarios: 13, farming_scenarios: 7, danger_scenarios: 1.5,
    mob_scenarios: 6.3, threat_scenarios: 6, survival_scenarios: 5, villager_scenarios: 0.4, agent_scenarios: 1.9, narration_scenarios: 0.8,
    crafting_scenarios: 2.5,
    smoke_scenarios: 0.6, bedrock_perception: 0.7, bedrock_memory: 0.5, bedrock_memory_scenarios: 2.2, bedrock_fair_play: 1.4,
    bedrock_storage: 1.5, bedrock_stow: 3.1, bedrock_smelting: 9, bedrock_farming: 7.5, bedrock_neighbor: 1.7,
    bedrock_threats: 7, bedrock_hazards: 2.2, skills_scenarios: 5,
};

// How much of a machine a script needs to itself, for the scripts that fail when other runs crowd the CPU:
// 'half' or 'all' of what the machine runs at once (its maxRuns in fleet.json), counted over both editions, so
// nothing else takes that share while it runs. Every script not named here takes one run's share. Named on
// evidence: a script that failed in a crowded round and passed when rerun on quiet machines.
//   danger_scenarios: the walk round a danger zone must keep 16 blocks off; a starved route search settles for
//     a nearer way. navigator_scenarios, bedrock_neighbor: the walk back must find the planks just built across
//     its way. legs_scenarios: the bot under ice must break through before its air runs out.
//     bedrock_threats: the shield must be up between the sound of a skeleton's shot and its arrow landing.
//     narration_scenarios (all of a machine, since it still failed with half): the server must answer a
//     torch's placement within 5 s.
export const SIZES = {
    danger_scenarios: 'half', navigator_scenarios: 'half', legs_scenarios: 'half', bedrock_neighbor: 'half',
    bedrock_threats: 'half',
    narration_scenarios: 'all',
};
