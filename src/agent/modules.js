// SPDX-License-Identifier: CC0-1.0
// The agent's modules: the one file that names them all.
//
// The order of this list is the order: of setup, and of everything the modules attach to the same point. Nothing
// is sorted and no order is worked out from what a module needs, so a change of order is a change to this list.
// Modules named in the `extra_modules` setting come after these, in the order named.
import settings from './settings.js';
import { createKernel, followBot, kernelOf, loadExtraModules } from './framework/index.js';
import { scopeOf } from './scope/scope.js';
import toldOnce from './told_once/index.js';
import selfPrompting from './self_prompting/index.js';
import vision from './vision/index.js';
import tickReflexes from './tick_reflexes/index.js';
import worldMemory from './memory/index.js';
import fairPlay from './fairplay/index.js';
import routing from './corridor/index.js';
import chestSorting from './storage/index.js';
import stashValuables from './stash/index.js';
import threatReflexes from './reflexes/index.js';
import smelting from './smelting/index.js';
import goodNeighbor from './neighbor/index.js';
import explore from './explore/index.js';
import farming from './farming/index.js';
import buildPlans from './build_plans/index.js';
import stuckRecovery from './recovery/index.js';
import toolCare from './toolcare/index.js';
import trips from './trips/index.js';
import ownerNotes from './owner_notes/index.js';
import goalKeeping from './goal_keeping/index.js';
import pastTalk from './past_talk/index.js';
import projects from './projects/index.js';
import brainLookups from './brain_lookups/index.js';
import situation from './situation/index.js';
import findPlayers from './locator/index.js';
import playerLooks from './player_looks/index.js';
import handOvers from './hand_overs/index.js';
import bagChanges from './bag_changes/index.js';
import failureLog from './failure_log/index.js';
import shortTools from './short_tools/index.js';
import budget from './budget/index.js';
import deathRecovery from './death_recovery/index.js';
import nights from './nights/index.js';
import safetyBack from './safety_back/index.js';
import defendFriends from './defend_friends/index.js';
import character from './character/index.js';
import addressing from './addressing/index.js';
import teamwork from './teamwork/index.js';
import people from './people/index.js';
import diary from './diary/index.js';
import wishes from './wishes/index.js';
import quickActions from './quick_actions/index.js';
import pageControls from './page/index.js';
import browserView from './browser_view/index.js';
import runLog from './run_log/index.js';
import liveLog from './live_log/index.js';
import training from './training/index.js';

/**
 * The built-in modules, in order. Mindcraft-CE's own come first, on as they always were; each of this fork's is
 * off unless its setting turns it on.
 */
export const MODULES = Object.freeze([
    // What the server says only once, kept for the modules that go by it.
    toldOnce,
    // Mindcraft-CE's goal (!goal): the agent prompts itself toward it while idle.
    selfPrompting,
    // Mindcraft-CE's camera (`allow_vision`), while fair play does not limit sight.
    vision,
    // Mindcraft-CE's reflexes on the physics tick, and its record of what the hand is busy with.
    tickReflexes,
    // Records what the bot sees, under fair play's rules of sight when they are in force, and its own when not.
    worldMemory,
    // Every world search answers only from what the bot can see. It locks cheat mode, and sees with memory's eyes.
    fairPlay,
    // Routes long walks over the map, and over corridors when fair play is off.
    routing,
    chestSorting,
    // Asks chest sorting for the bot's own chests.
    stashValuables,
    threatReflexes,
    smelting,
    goodNeighbor,
    explore,
    farming,
    buildPlans,
    stuckRecovery,
    toolCare,
    trips,
    ownerNotes,
    goalKeeping,
    pastTalk,
    // What the bots of one world do together; a part of it is a goal.
    projects,
    brainLookups,
    situation,
    // Players out of view: told of, and gone to by the locator bar.
    findPlayers,
    // Where a player who speaks looks.
    playerLooks,
    // A bot that is brought something by another waits for it.
    handOvers,
    bagChanges,
    failureLog,
    // What a job is offered of all the tools there are.
    shortTools,
    // Says how its usage limits stand (`usage_budget`), once one is set.
    budget,
    deathRecovery,
    nights,
    // After the modules whose modes it gives back.
    safetyBack,
    // Says whom a mob is after, for the fight of the threat reflexes.
    defendFriends,
    // What makes the bot a companion or a helper.
    character,
    addressing,
    // A helper and the bot it helps. It does nothing until a helper's profile names its lead.
    teamwork,
    people,
    diary,
    wishes,
    quickActions,
    // What a person can do to the bot from the MindServer page.
    pageControls,
    // Shows a person at the web page what the bot sees. It does nothing to the bot.
    browserView,
    // Last: they record what the others did.
    runLog,
    liveLog,
    training,
]);

// How long the modules have to finish at the end. The MindServer kills a process it asked to stop after 5 s.
const END_DEADLINE_MS = 3000;

/**
 * The modules an agent with these settings runs: the built-in ones, then its `extra_modules`. Read before the
 * bot is made, because loading a file takes a moment and the modules must be set up in the same tick as the bot.
 * @param {object} [config] - the settings
 * @returns {Promise<object[]>} the manifests, in order
 */
export async function listModules(config = settings) {
    return [...MODULES, ...await loadExtraModules(config.extra_modules ?? [])];
}

/**
 * Sets up an agent's modules, once it has its bot, and has the bot's lifetimes told to them. A module that fails
 * to set up throws from here, which stops the agent. One that fails later, at a spawn or a change of world, stops
 * it too, through its exit, so the history and the other modules' files are saved first.
 * @param {object} agent - the agent, with `bot` and `prompter`
 * @param {object[]} manifests - from `listModules`
 * @param {object} [options]
 * @param {object} [options.config] - the settings
 * @returns {object} the agent's kernel
 */
export function startModules(agent, manifests, { config = settings } = {}) {
    const onFailure = error => {
        if (typeof agent.exit !== 'function') throw error;
        console.error(`[modules] ${agent.name}: ${error.message}`, error.cause?.stack ?? error.stack ?? '');
        if (agent.spawned && typeof agent.cleanKill === 'function') agent.cleanKill(`A module failed: ${error.message}`, 1);
        else agent.exit(1);
    };
    const kernel = createKernel({ agent, config, profile: agent.prompter?.profile ?? {}, onFailure });
    kernel.bind(agent.bot);
    kernel.load(manifests);
    followBot(kernel, agent.bot, { scope: bot => scopeOf(bot, config), onFailure });
    return kernel;
}

/**
 * What the modules must do before the process exits (save their files), waited for up to a deadline. An agent
 * that never got its modules has nothing to wait for.
 * @param {object} agent
 * @param {object} [why] - told to every "end" handler
 * @param {string|null} [why.reason] - why the agent is ending, in words (the shutdown message)
 * @param {number|null} [why.code] - the exit code
 * @returns {Promise<void>}
 */
export async function endModules(agent, { reason = null, code = null } = {}) {
    await kernelOf(agent)?.end({ deadlineMs: END_DEADLINE_MS, reason, code });
}

/**
 * The modules' end for a process that is going already and waits for nothing (an uncaught error, a
 * `process.exit` that did not come through the agent's): every "end" handler is called, and what it does at once
 * is done. World memory's last save is synchronous, so it is written. After `endModules` this does nothing: the
 * end comes once.
 * @param {object} agent
 * @param {{reason?: string|null, code?: number|null}} [why] - as for `endModules`
 */
export function endModulesNow(agent, { reason = null, code = null } = {}) {
    kernelOf(agent)?.end({ deadlineMs: 0, reason, code });
}
