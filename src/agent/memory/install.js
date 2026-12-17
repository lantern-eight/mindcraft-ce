// SPDX-License-Identifier: CC0-1.0
// Turns world memory on for one agent, behind its own setting (`world_memory`), with fair play on or off.
//
// Memory records only what was in view. Those are perception's eyes (perception/perception.js): it says what the
// bot saw, and only that is stored, so memory is never x-ray. Memory needs the eyes and nothing else of fair
// play: no reach limit, chat guard, operator check or fair answers to world.js come with it. With fair play on,
// memory records under fair play's rules of sight and fair play answers from memory's perception, so the two
// see alike and a search finds what the bot remembers as well as what it sees. With fair play off, memory
// records under strict sight all round the bot (nothing behind a wall, in every direction), and world.js keeps
// answering as the stock bot does: what memory holds is asked for with !recall.
//
// Each world and dimension gets its own memory: a spawn in a new dimension closes one and opens another.
//
// Memory imports only what it is built on (perception, the edition seam, the per-world scope) and Mindcraft-CE's
// files (fair play's policy among them), none of this fork's other features. What it can use of them (what a spot costs to walk, whose a block
// is, who asked for what the bot is doing, how a trip may get past a blockage, the hook travel asks before it
// plans a walk) it is handed as links when it is installed; NO_LINKS says what each is for, and what memory does
// without it. library/memory_links.js fills them in for this fork.
import { routeMemory } from './route_memory.js';
import settings from '../settings.js';
import { createPerception } from '../perception/perception.js';
import { sightRules } from '../perception/rules.js';
import { resolvePolicy } from '../fairplay/policy.js';
import { registerCommand } from '../commands/index.js';
import * as skills from '../library/skills.js';
import pf from 'mineflayer-pathfinder';
import { waypointListener } from './waypoints.js';
import { forgetPlaceCommand, goToPlace, namePlaceCommand, placesCommand, recallCommand, rememberToldPlaceCommand, tellWaypoint, withNotes } from './commands.js';
import { adoptFormerScope } from '../scope/files.js';
import { moveKindOf } from './kinds.js';
import { createNavigator, pathfinderLegs, targetOf } from './navigator.js';
import { createRecorder } from './recorder.js';
import { isFormerScope, scopeOf } from '../scope/scope.js';
import { openMemory } from './store.js';
import { RECORDER, STORE, memoryQuestions, recorderOf } from './handle.js';
import { actionContext } from '../action_context.js';

/**
 * What memory can be handed of the modules round it, each with what memory does when it isn't. A link left out
 * of `links` takes its place from here.
 */
export const NO_LINKS = Object.freeze({
    /** (bot, point) => number: what a spot costs a remembered way. A way that leads deeper into a dearer
     *  place is left to ordinary travel, which goes round it. Without it every spot costs nothing. */
    priceAt: () => 0,
    /** (bot, point) => boolean: whether the bot's legs turned back from this spot. A way that ends in such a
     *  place is left to ordinary travel. Without it, none. */
    givenUpAt: () => false,
    /** (bot, cell) => string|null: why a remembered block may not be dug, being someone's, or null. A way
     *  blocked by someone's block makes the rest of the trip dig nothing. Without it, no block is anyone's. */
    ownerOf: () => null,
    /** (bot, field) => string|null: whose a remembered field is, for !recall. Without it, !recall names no
     *  owners. */
    fieldOwnerOf: () => null,
    /** (bot, thing) => string|null: whose a remembered chest is, in a word or two ("Alex's", "unclaimed"), for
     *  !recall, or null for a thing that is no chest. Without it, !recall names no owners. */
    chestOwnerOf: () => null,
    /** (agent) => {behind: () => {asked, by}, soleAsker?: () => {asked, by}}: who is behind what the bot is
     *  doing now, so that only a player can tell the bot of a place; and, when it is plain, who is behind an
     *  action as it starts, whom what it builds to keep is for. Without it, who told is not recorded, and what
     *  the bot builds is its own. */
    watchRequests: () => ({ behind: () => ({}) }),
    /** (bot, block) => 'kept'|'temporary': whether a block the bot just placed is to stay (a wall, a chest),
     *  or only got it somewhere and may be taken down again (a pillar, a bridge). A kept block is tagged with
     *  the player who asked for it. Without it, every block the bot places is temporary. */
    placementKind: () => 'temporary',
    /** (bot, movements) => void: shapes the pathfinder's movements for a hop that gets past a blockage on the
     *  trail, as the trip in flight may go (on foot only, say). Without it, the careful settings alone. */
    shapeMovements: () => {},
    /** (guide) => void: hands travel the guide it asks before it plans a walk, (bot, goal, log) => found.
     *  Without it, travel never follows the trail, and only !goToPlace and the commands use memory. */
    useTravelGuide: () => {},
});

/** The links given, with NO_LINKS standing in for any left out. */
const withDefaults = links => ({ ...NO_LINKS, ...Object.fromEntries(Object.entries(links ?? {}).filter(([, way]) => way)) });

// One navigator per bot, for the world it is in now. Travel has a single hook for every bot in the
// process, so the guide installed there looks the bot's own navigator up here.
const navigators = new WeakMap();

/**
 * The guide travel calls before it plans a walk: follows the trail when this bot knows a way, and says
 * what it found: `followed` when it walked part of the way, `noDigging` when the way was blocked by someone's
 * build.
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
 * @param {object} options.rules - the rules of sight perception works under (perception/rules.js)
 * @param {string} options.scope - which world and dimension, from `scopeOf` in scope/scope.js
 * @param {string} options.baseDir - the folder holding every scope's memory
 * @param {object} [options.perceptionOptions] - passed on to createPerception
 * @param {object} [options.links] - what memory is handed of the modules round it (NO_LINKS)
 * @param {() => {asked?: boolean|null, by?: string|null}} [options.whoAsked] - who is behind the action placing a
 *   block now, so that a block built for a player is tagged with their name
 * @returns {{memory: object, recorder: object, perception: object, navigator: object|null}}
 */
export function attachWorldMemory({ bot, rules, scope, baseDir, perceptionOptions = {}, links = NO_LINKS, whoAsked = () => ({}) }) {
    links = withDefaults(links);
    // The recorder and perception need each other: perception answers from what the recorder wrote,
    // and the recorder looks with perception's eyes. The recorder is made first and given its eyes after.
    let recorder = null;
    const memory = openMemory({ baseDir, scope, canWalkStraight: (a, b) => recorder.canWalkStraight(a, b) });
    // A block the bot places to stay is kept for the player who asked for it, or as its own when nobody did.
    const placement = block => {
        if (links.placementKind(bot, block) !== 'kept') return { tag: 'placed' };
        const behind = whoAsked() ?? {};
        return { tag: 'kept', owner: behind.asked ? behind.by : null };
    };
    recorder = createRecorder({ bot, memory, placement });
    const perception = createPerception({ bot, rules, memory: recorder.view, ...perceptionOptions });
    recorder.attach(perception);
    // Travel follows the trail from here on, when memory is handed its hook. A bot without the pathfinder (a
    // test stub) simply has none.
    // A remembered block stands in the way when it is solid and is not a door or gate, which opens.
    const blocksWay = name => bot.registry.blocksByName[name]?.boundingBox === 'block' && moveKindOf(name) !== 'door';
    // A way that leads deeper into a place that costs more to walk, or into one the bot's legs turned back from,
    // is left to ordinary travel, which goes round it. So is one that ends in a place the legs turned back
    // from, wherever it starts. A way blocked by someone's block is handled as their build.
    const priceAt = point => links.priceAt(bot, point);
    const givenUpAt = point => links.givenUpAt(bot, point);
    const isDoor = name => moveKindOf(name) === 'door';
    const ownerOf = cell => links.ownerOf(bot, cell);
    const legs = pathfinderLegs(bot, { shapeMovements: movements => links.shapeMovements(bot, movements) });
    const navigator = bot.pathfinder ? createNavigator({ memory, legs, blocksWay, isDoor, ownerOf, priceAt, givenUpAt }) : null;
    if (navigator) {
        navigators.set(bot, navigator);
        links.useTravelGuide(guide);
    } else navigators.delete(bot);
    return { memory, recorder, perception, navigator };
}

/**
 * The rules of sight memory records under with fair play off: strict sight all round the bot. Only what a line
 * from its eyes reaches, in every direction, as nothing turns the bot to look.
 */
export const RECORDING_RULES = sightRules({ fov_degrees: 360 });

// The last saves of the memories open in this process, run when it exits. Saving is synchronous, so it
// finishes inside process.exit. One listener on the process, however many memories are opened.
const savedAtExit = new Set();
process.once('exit', () => { for (const save of savedAtExit) save(); });

/**
 * Turns world memory on for an agent, once: opens it at every spawn into a new world or dimension, records what
 * the bot sees, saves it, adds the commands that ask it, and adds what the bot noticed had changed to the result
 * of the action it noticed it during. Called from agent.js before fair play is installed, so that fair play can
 * see with memory's eyes.
 * @param {object} agent - the CE Agent, after initModes
 * @param {object} [options]
 * @param {object} [options.config] - the settings; the profile's own win
 * @param {object} [options.rules] - the rules of sight to record under: fair play's when it is on, else
 *   RECORDING_RULES
 * @param {string} [options.memoryDir] - where each world's memory is kept
 * @param {object} [options.links] - what memory is handed of the modules round it; see NO_LINKS for each, and
 *   for what memory does without it
 * @returns {object|null} the memory handle (also on agent.worldMemory), or null when `world_memory` is off
 */
export function installWorldMemory(agent, { config = settings, rules = null, memoryDir = null, perceptionOptions = {},
    saveEveryMs = 60_000, links = NO_LINKS } = {}) {
    if (agent.worldMemory) return agent.worldMemory;
    const merged = { ...config, ...(agent.prompter?.profile ?? {}) };
    // The shipped settings turn world memory on. A config that leaves the key out gets none.
    if (merged.world_memory !== true) return null;
    const bot = agent.bot;
    const policy = resolvePolicy(merged);
    const sight = rules ?? (policy.mode === 'off' ? RECORDING_RULES : policy);
    if (agent.fairPlay) console.warn('[world memory] Installed after fair play, which then sees without what the bot remembers. Install world memory first.');
    const worldDir = memoryDir ?? `./bots/${agent.name}/memory`;
    const perceptionListeners = new Set();
    links = withDefaults(links);
    // Who asked for each action, taken as it starts. What it builds to keep is theirs, whoever chats while it
    // runs. Only one player plainly behind it counts: with two in the picture, or the bot's own prompting beside
    // a player's, what it builds is its own. A mode's action (a torch, say) is always the bot's own, as is
    // whatever it places outside any action.
    const actionAskers = new Map();
    let watcher = null;
    const onActionStart = ({ action, id } = {}) => {
        if (id == null) return;
        const own = String(action ?? '').startsWith('mode:') || !watcher;
        actionAskers.set(id, own ? {} : (watcher.soleAsker?.() ?? watcher.behind()));
    };
    const onActionEnd = ({ id } = {}) => actionAskers.delete(id);
    bot.on('action_start', onActionStart);
    bot.on('action_complete', onActionEnd);
    // The store and the recorder are memory's own, under keys only its files hold (handle.js); code elsewhere
    // asks the handle's questions instead.
    const handle = {
        [STORE]: null, [RECORDER]: null,
        perception: null, navigator: null, scope: null, rules: sight,
        waypoints: null, asker: () => ({}), links,
        /** The action result with any change the bot noticed along the way added, once each. */
        withNotes: result => withNotes(result, handle[STORE]),
        /**
         * Calls `listener(perception)` with each new perception memory opens (one per world and dimension),
         * and with the one open now. Fair play sees with it.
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
                handle[STORE]?.save({ budgetMs });
            } catch (error) { console.warn('[world memory] Could not save what the bot remembers:', error.message); }
        },
    };
    Object.defineProperties(handle, Object.getOwnPropertyDescriptors(memoryQuestions(handle)));

    // Each spawn may be a new dimension (or a new world identity), and each scope has its own memory.
    const onSpawn = () => {
        const scope = scopeOf(bot, merged);
        if (handle.scope === scope && handle.perception) return;
        handle.save({ budgetMs: Infinity });
        handle[RECORDER]?.stop();
        handle.perception?.stop();
        handle.scope = scope;
        // Memory kept under this world's old name (scopes once included the address) is brought along.
        adoptFormerScope(worldDir, scope, { isFormer: old => isFormerScope(old, scope), say: note => console.log(`[world memory] ${note}`) });
        const { memory, recorder, perception, navigator } = attachWorldMemory({ bot, rules: sight, scope, baseDir: worldDir, perceptionOptions, links,
            whoAsked: () => actionAskers.get(actionContext(bot)?.id) ?? {} });
        Object.assign(handle, { [STORE]: memory, [RECORDER]: recorder, perception, navigator });
        recorder.start();
        handle.perception.start();
        for (const listener of perceptionListeners) listener(handle.perception);
    };
    bot.on('spawn', onSpawn);
    if (bot.entity?.position && bot.registry) onSpawn(); // already spawned (tests, late install)

    const saveTimer = setInterval(() => handle.save(), saveEveryMs);
    saveTimer.unref?.();
    // The last save runs when the connection ends, or when the process exits first: the agent exits from its
    // own listener on the connection's end, which runs before this one, and when it is asked to stop.
    const lastSave = () => handle.save({ budgetMs: Infinity });
    savedAtExit.add(lastSave);
    bot.on('end', () => {
        clearInterval(saveTimer);
        handle[RECORDER]?.stop();
        handle.perception?.stop();
        savedAtExit.delete(lastSave);
        lastSave();
    });

    if (agent.actions?.runAction) {
        const runAction = agent.actions.runAction.bind(agent.actions);
        // Notes go only on a result the model reads: an action it asked for ("action:..."), not a mode's, a
        // goal's or one run again from idle (`resumed`), whose results go to no one, and a change said once there
        // would be said to no one. The same test as src/agent/read_by_model.js, kept here so memory stands alone.
        agent.actions.runAction = async (label, fn, options) => {
            const result = await runAction(label, fn, options);
            const read = String(label ?? '').startsWith('action:') && !options?.resumed;
            return read ? handle.withNotes(result) : result;
        };
    }

    // The model's ways to ask what the bot remembers. Memory's !recall passes the questions put as a spot on to
    // the map's !mapRecall.
    registerCommand(recallCommand);
    registerCommand(placesCommand);
    registerCommand(namePlaceCommand);
    // Places a player told the bot of. Who is behind each request is kept, so only a player can tell (the model
    // acting on its own idea can't make one up) and the place records who said so.
    watcher = links.watchRequests(agent);
    handle.asker = () => watcher.behind();
    registerCommand(rememberToldPlaceCommand);
    registerCommand(forgetPlaceCommand);
    registerCommand(goToPlaceCommandSpec, { action: true });
    // A waypoint a player shares from a map mod is them telling where a place is: saved at once, answered in a
    // line of chat, and noted for the model, with no model call to read it.
    handle.waypoints = waypointListener(agent, (player, waypoint) => {
        const reply = tellWaypoint({ memory: handle[STORE], here: agent.bot?.entity?.position, scope: handle.scope,
            baseDir: worldDir, player, waypoint });
        if (!reply) return false;
        try { agent.openChat?.(reply); } catch { /* chat may not be ready yet */ }
        return true;
    });
    // Saved places (!rememberHere, !goToRememberedPlace) now live in world memory, as places.
    if (agent.memory_bank) agent.memory_bank = placeBank(() => handle[STORE], agent.memory_bank);
    // What a trip routed over Cartography's map asks of memory: places on the way, bridges, how it ended.
    agent.memory ??= routeMemory(() => handle[STORE]);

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
            const recorder = recorderOf(agent);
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
