// SPDX-License-Identifier: CC0-1.0
// Turns world memory on for one agent, behind its own setting (`world_memory`), with fair play on or off.
//
// Memory records only what was in view. Those are perception's eyes (fairplay/perception.js): it says what the
// bot saw, and only that is stored, so memory is never x-ray. Memory uses the eyes and nothing else of fair play:
// no reach limit, chat guard, operator check or fair answers to world.js come with it. With fair play on, the
// fair-play installer opens memory itself and the two share one perception, under fair play's rules of sight.
// With fair play off, memory makes a perception of its own just to record, under strict sight all round the bot
// (nothing behind a wall, in every direction), and world.js keeps answering as the stock bot does.
//
// Each world and dimension gets its own memory: a spawn in a new dimension closes one and opens another.
import settings from '../settings.js';
import { resolvePolicy } from '../fairplay/policy.js';
import { fairLegsOf } from '../fairplay/fair_legs.js';
import { createPerception } from '../fairplay/perception.js';
import { protectorOf } from '../neighbor/enforce.js';
import { setTravelGuide } from '../library/travel_guide.js';
import { placeCostAt } from '../library/place_costs.js';
import { blacklistCommands, getCommand, registerCommand } from '../commands/index.js';
import * as skills from '../library/skills.js';
import pf from 'mineflayer-pathfinder';
import { requestWatcher } from '../storage/asker.js';
import { waypointListener } from './waypoints.js';
import { forgetPlaceCommand, goToPlace, namePlaceCommand, placesCommand, recallCommand, rememberToldPlaceCommand, tellWaypoint, withNotes } from './commands.js';
import { adoptFormerScope } from './files.js';
import { moveKindOf } from './kinds.js';
import { createNavigator, pathfinderLegs, targetOf } from './navigator.js';
import { createRecorder } from './recorder.js';
import { isFormerScope, scopeOf } from './scope.js';
import { openMemory } from './store.js';

// What a spot in a place the bot's legs turned back from costs a remembered way: enough that no way is followed
// into one.
const SHUNNED_PRICE = 20;

/**
 * What a spot costs a way the bot remembers: what its routes pay to enter the place (a danger zone), and more
 * in a place its legs turned back from and go round for now. The trail the bot laid going into such a place is
 * the way it just gave up.
 * @param {object} bot
 * @param {{x: number, y: number, z: number}} point
 */
export function wayPriceAt(bot, point) {
    return placeCostAt(bot, point.x, point.y, point.z)
        + (fairLegsOf(bot)?.shunnedAt?.(point.x, point.y, point.z) ? SHUNNED_PRICE : 0);
}

// One navigator per bot, for the world it is in now. Travel has a single hook for every bot in the
// process, so the guide installed there looks the bot's own navigator up here.
const navigators = new WeakMap();

/**
 * The guide travel calls before it plans a walk: follows the trail when this bot knows a way, and says
 * what it found (see travel_guide.js): `noDigging` when the way was blocked by someone's build.
 * Anything that goes wrong is logged and left to ordinary travel, except an interrupt, which has to
 * reach the caller so the walk really stops.
 */
async function guide(bot, goal, log) {
    const navigator = navigators.get(bot);
    const target = navigator ? targetOf(goal) : null;
    if (!target) return null;
    try {
        return await navigator.follow(target, { say: text => log(bot, text) });
    } catch (error) {
        if (bot.interrupt_code) throw error;
        console.warn('[world memory] Could not follow the trail:', error.message);
        return null;
    }
}

/**
 * Opens the memory for a scope, and makes the recorder that fills it and the perception that answers
 * from it.
 * @param {object} options
 * @param {object} options.bot - the mineflayer bot, spawned
 * @param {object} options.policy - the rules of sight perception works under (fairplay/policy.js)
 * @param {string} options.scope - which world and dimension, from `scopeOf` in memory/scope.js
 * @param {string} options.baseDir - the folder holding every scope's memory
 * @param {object} [options.perceptionOptions] - passed on to createPerception
 * @returns {{memory: object, recorder: object, perception: object, navigator: object|null}}
 */
export function attachWorldMemory({ bot, policy, scope, baseDir, perceptionOptions = {} }) {
    // The recorder and perception need each other: perception answers from what the recorder wrote,
    // and the recorder looks with perception's eyes. The recorder is made first and given its eyes after.
    let recorder = null;
    const memory = openMemory({ baseDir, scope, canWalkStraight: (a, b) => recorder.canWalkStraight(a, b) });
    recorder = createRecorder({ bot, memory });
    const perception = createPerception({ bot, policy, memory: recorder.view, ...perceptionOptions });
    recorder.attach(perception);
    // Travel follows the trail from here on. A bot without the pathfinder (a test stub) simply has none.
    // A remembered block stands in the way when it is solid and is not a door or gate, which opens.
    const blocksWay = name => bot.registry.blocksByName[name]?.boundingBox === 'block' && moveKindOf(name) !== 'door';
    // A way that leads deeper into a place the bot's routes pay to enter (a danger zone), or into one its legs
    // turned back from, is left to ordinary travel, which goes round it. So is one that ends in a place the
    // legs turned back from, wherever it starts.
    const priceAt = point => wayPriceAt(bot, point);
    const givenUpAt = point => !!fairLegsOf(bot)?.shunnedAt?.(point.x, point.y, point.z);
    // Whether a remembered block is someone's is good-neighbor rules' question, asked of the bot's protector
    // when the rule is on. With it off, no blocker is anyone's and blocked ways are handled as before.
    const isDoor = name => moveKindOf(name) === 'door';
    const ownerOf = cell => protectorOf(bot)?.refusal({ name: cell.name, position: cell, rememberedAt: 0 }) ?? null;
    const navigator = bot.pathfinder ? createNavigator({ memory, legs: pathfinderLegs(bot), blocksWay, isDoor, ownerOf, priceAt, givenUpAt }) : null;
    if (navigator) {
        navigators.set(bot, navigator);
        setTravelGuide(guide);
    } else navigators.delete(bot);
    return { memory, recorder, perception, navigator };
}

/**
 * The rules of sight memory records under: fair play's own when it is on, so that memory and fair play see
 * alike. With it off, strict sight all round the bot: only what a line from its eyes reaches, in every
 * direction, as nothing else of fair play turns the bot to look.
 * @param {object} config - the settings, with the profile's over them
 */
export function memoryPolicy(config) {
    const policy = resolvePolicy(config);
    if (policy.mode !== 'off') return policy;
    return resolvePolicy({ ...config, fair_play: 'custom', fair_play_custom: { fov_degrees: 360 } });
}

/**
 * Turns world memory on for an agent, once: opens it at every spawn into a new world or dimension, records what
 * the bot sees, saves it, and adds the commands that ask it. The fair-play installer calls this itself when fair
 * play is on, so that the two share one perception; agent.js calls it after that, which then finds it already on.
 * @param {object} agent - the CE Agent, after initModes
 * @param {object} [options]
 * @param {object} [options.config] - the settings
 * @param {object} [options.policy] - the rules of sight to record under; `memoryPolicy(config)` when not given
 * @param {string} [options.memoryDir] - where each world's memory is kept
 * @param {boolean} [options.wrapActions] - add change notes to action results here. Fair play adds them itself,
 *   with its own sentence for an empty-handed search, so that the two come in one order
 * @returns {object|null} the memory handle (also on agent.worldMemory), or null when `world_memory` is off
 */
export function installWorldMemory(agent, { config = settings, policy = null, memoryDir = null, perceptionOptions = {},
    wrapActions = true, saveEveryMs = 60_000 } = {}) {
    if (agent.worldMemory) return agent.worldMemory;
    // The shipped settings turn world memory on. A config that leaves the key out gets none.
    if (config.world_memory !== true) return null;
    const bot = agent.bot;
    const rules = policy ?? memoryPolicy({ ...config, ...(agent.prompter?.profile ?? {}) });
    const worldDir = memoryDir ?? `./bots/${agent.name}/memory`;
    const perceptionListeners = new Set();
    const handle = {
        memory: null, recorder: null, perception: null, navigator: null, scope: null, policy: rules,
        waypoints: null, asker: () => ({}),
        /** The action result with any change the bot noticed along the way added, once each. */
        withNotes: result => withNotes(result, handle.memory),
        /**
         * Calls `listener(perception)` with each new perception memory opens (one per world and dimension),
         * and with the one open now. Fair play hangs its own wiring on it.
         * @returns {() => void} stops listening
         */
        onPerception(listener) {
            perceptionListeners.add(listener);
            if (handle.perception) listener(handle.perception);
            return () => perceptionListeners.delete(listener);
        },
        /** Saves what the bot remembers. The timer's saves get a few milliseconds and carry on next time. */
        save({ budgetMs = 8 } = {}) {
            try {
                handle.memory?.save({ budgetMs });
            } catch (error) { console.warn('[world memory] Could not save what the bot remembers:', error.message); }
        },
    };

    // Each spawn may be a new dimension (or a new world identity), and each scope has its own memory.
    const onSpawn = () => {
        const scope = scopeOf(bot, config);
        if (handle.scope === scope && handle.perception) return;
        handle.save({ budgetMs: Infinity });
        handle.recorder?.stop();
        handle.perception?.stop();
        handle.scope = scope;
        // Memory kept under this world's old name (scopes once included the address) is brought along.
        adoptFormerScope(worldDir, scope, { isFormer: old => isFormerScope(old, scope), say: note => console.log(`[world memory] ${note}`) });
        Object.assign(handle, attachWorldMemory({ bot, policy: rules, scope, baseDir: worldDir, perceptionOptions }));
        handle.recorder.start();
        handle.perception.start();
        for (const listener of perceptionListeners) listener(handle.perception);
    };
    bot.on('spawn', onSpawn);
    if (bot.entity?.position && bot.registry) onSpawn(); // already spawned (tests, late install)

    const saveTimer = setInterval(() => handle.save(), saveEveryMs);
    saveTimer.unref?.();
    bot.on('end', () => {
        clearInterval(saveTimer);
        handle.recorder?.stop();
        handle.perception?.stop();
        handle.save({ budgetMs: Infinity });
    });

    if (wrapActions && agent.actions?.runAction) {
        const runAction = agent.actions.runAction.bind(agent.actions);
        agent.actions.runAction = async (label, fn, options) => handle.withNotes(await runAction(label, fn, options));
    }

    // The model's ways to ask what the bot remembers. The map's !recall gives way to memory's, which passes it
    // the questions put as a spot.
    if (getCommand('!recall') && getCommand('!recall') !== recallCommand) blacklistCommands(['!recall']);
    registerCommand(recallCommand);
    registerCommand(placesCommand);
    registerCommand(namePlaceCommand);
    // Places a player told the bot of. Who is behind each request is kept, so only a player can tell (the model
    // acting on its own idea can't make one up) and the place records who said so.
    const watcher = requestWatcher(agent);
    handle.asker = () => watcher.behind();
    registerCommand(rememberToldPlaceCommand);
    registerCommand(forgetPlaceCommand);
    registerCommand(goToPlaceCommandSpec, { action: true });
    // A waypoint a player shares from a map mod is them telling where a place is: saved at once, answered in a
    // line of chat, and noted for the model, with no model call to read it.
    handle.waypoints = waypointListener(agent, (player, waypoint) => {
        const reply = tellWaypoint({ memory: handle.memory, here: agent.bot?.entity?.position, scope: handle.scope,
            baseDir: worldDir, player, waypoint });
        if (!reply) return false;
        try { agent.openChat?.(reply); } catch { /* chat may not be ready yet */ }
        return true;
    });
    // Saved places (!rememberHere, !goToRememberedPlace) now live in world memory, as places.
    if (agent.memory_bank) agent.memory_bank = placeBank(() => handle.memory, agent.memory_bank);

    agent.worldMemory = handle;
    console.log('[world memory] On.');
    return handle;
}

/**
 * Walks to a place's spot. A told place may have no height: then anywhere at that x and z will do, and
 * the pathfinder finds the ground. Ordinary travel plans the way, through the trail where it leads there.
 */
async function walkToSpot(bot, spot) {
    if (spot.y !== null) return skills.goToPosition(bot, spot.x, spot.y, spot.z, 2);
    try {
        await skills.goToGoal(bot, new pf.goals.GoalNearXZ(spot.x, spot.z, 2));
    } catch (error) {
        skills.log(bot, `Pathfinding stopped: ${error.message}.`);
        return false;
    }
    const p = bot.entity.position;
    return Math.hypot(p.x - spot.x, p.z - spot.z) <= 3;
}

/** Runs a command's work as one of the bot's actions, as the built-in action commands do. */
export function asAction(label, fn) {
    const run = async (agent, args, structured) => {
        const result = await agent.actions.runAction(`action:${label}`, () => fn(agent, ...args), { timeout: -1 });
        if (structured) return result;
        if (result.interrupted && !result.timedout) return;
        return result.message;
    };
    const perform = (agent, ...args) => run(agent, args, false);
    perform.structured = (agent, ...args) => run(agent, args, true);
    return perform;
}

// !goToPlace: an action, as walking is. After arriving at a told spot it lets the look-around the arrival
// started finish, so the place is checked against what the bot saw there.
const goToPlaceCommandSpec = {
    name: '!goToPlace',
    description: 'Go to a place you know by name: one you found, named, or were told of (see !places). A told place is confirmed once you see it.',
    params: { 'name': { type: 'string', description: 'The name of the place.' } },
    perform: asAction('goToPlace', async (agent, name) => skills.log(agent.bot, await goToPlace(agent, name, {
        goTo: walkToSpot,
        settle: async () => {
            // The look-around starts on the recorder's next slice after the bot stops; give it that, then let it finish.
            await new Promise(r => setTimeout(r, 400));
            const recorder = agent.worldMemory?.recorder;
            for (let waited = 0; recorder?.busy && waited < 5000 && !agent.bot.interrupt_code; waited += 100) await new Promise(r => setTimeout(r, 100));
        },
    }))),
};

/**
 * Saved places, kept in world memory. It stands in for Mindcraft-CE's MemoryBank (a name-to-position
 * map behind !rememberHere and !goToRememberedPlace) and offers the same five calls, so the commands
 * and the agent system's save file work unchanged. A name saved here becomes a place: it gets the trail
 * crumb the bot stood on, shows up in !places, and can be asked about with !recall.
 *
 * The original bank is kept underneath. It still holds everything, so turning world memory off loses
 * nothing, and it answers on its own while no world is open (before the first spawn).
 *
 * @param {() => object|null} getMemory - the open memory, or null
 * @param {object} bank - the MemoryBank being stood in for
 */
export function placeBank(getMemory, bank) {
    const adopt = (name, pos) => {
        const memory = getMemory();
        if (memory && Array.isArray(pos) && !memory.places.byName(name)) memory.places.remember(name, { x: pos[0], y: pos[1], z: pos[2] });
    };
    return {
        rememberPlace(name, x, y, z) {
            bank.rememberPlace(name, x, y, z);
            const memory = getMemory();
            memory?.places.remember(name, { x, y, z }, { crumb: memory.trail.current });
        },
        recallPlace(name) {
            // A told place with no height has no position this call can give; !goToPlace walks to it.
            const spot = getMemory()?.places.byName(name)?.spot;
            return spot && spot.y !== null ? [spot.x, spot.y, spot.z] : bank.recallPlace(name);
        },
        getJson: () => bank.getJson(),
        loadJson(json) {
            bank.loadJson(json);
            for (const [name, pos] of Object.entries(json ?? {})) adopt(name, pos); // places saved before world memory was on
        },
        getKeys() {
            const names = new Set(bank.getKeys().split(', ').filter(Boolean));
            const memory = getMemory();
            for (const place of memory?.places.near({ x: 0, y: 0, z: 0 }, { limit: Infinity }) ?? []) if (place.name) names.add(place.name);
            return [...names].join(', ');
        },
    };
}
