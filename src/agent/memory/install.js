// SPDX-License-Identifier: CC0-1.0
// Turns world memory on for one agent, behind its own setting (`world_memory`), with fair play on or off.
//
// Memory records only what was in view. Those are perception's eyes (perception/perception.js): it says what the
// bot saw, and only that is stored, so memory is never x-ray. Memory needs the eyes and nothing of fair play:
// no reach limit, chat guard, operator check or fair answers to world.js come with it. With fair play on,
// memory records under fair play's rules of sight, which it asks for (perception/points.js), and its perception
// is the one fair play goes by. Without rules in force, memory makes a perception just to record, under strict
// sight all round the bot (nothing behind a wall, in every direction), and world.js keeps answering as the
// stock bot does.
//
// Each world and dimension gets its own memory: a spawn in a new dimension closes one and opens another.
//
// Memory imports only what it is built on (perception, the edition seam, the per-world scope), Mindcraft-CE's
// files and three helpers this fork's modules share (who asked for what the bot is doing, how a trip in flight may
// go, whether the bot may take from a chest), none of this fork's other features. What it can use of them (what a
// spot costs to walk, whose a block or a field is, whether a block it placed is to stay) it asks at slots of its own
// (points.js), where each fallback is what memory does when nobody answers.
import { routeMemory } from './route_memory.js';
import { MemoryColumns } from './map_feed.js';
import { fromAbove } from './from_above.js';
import { ask, defineModule, runAlone } from '../framework/index.js';
import { LOOK_ROUND, PERCEPTION, SIGHT_RULES } from '../perception/points.js';
import { BLOCK_OWNER, CHEST_OWNERS, FIELD_OWNERS, GIVEN_UP, PLACEMENT_KIND, WAY_PRICE, WORLD_MEMORY } from './points.js';
import { askerOf } from '../turn/asker.js';
import { shapeForTrip } from '../library/trip_way.js';
import { OPEN_BLOCK } from '../body/points.js';
import { NEWS } from '../turn/points.js';
import { chestRefusal } from '../library/chest_rule.js';
import { LAST_SEEN, ROUTE_MEMORY, TRAVEL_GUIDE } from '../library/points.js';
import { SAVED_PLACES } from '../points.js';
import { MAP_SOURCE } from '../topography/points.js';
import { createPerception } from '../perception/perception.js';
import { sightRules } from '../perception/rules.js';
import { COMMANDS } from '../commands/points.js';
import { PAGE_REQUESTS } from '../page/points.js';
import * as skills from '../library/skills.js';
import pf from 'mineflayer-pathfinder';
import { takeWaypoints } from './waypoints.js';
import { goToPlace, landmarksText, lastSeenText, memoryList, tellWaypoint } from './commands.js';
import { newsOf } from './news.js';
import { adoptFormerScope } from '../scope/files.js';
import { moveKindOf } from './kinds.js';
import { createNavigator, pathfinderLegs, targetOf } from './navigator.js';
import { createRecorder } from './recorder.js';
import { isFormerScope, scopeOf } from '../scope/scope.js';
import { openMemory } from './store.js';
import { RECORDER, STORE, memoryQuestions, recorderOf } from './handle.js';
import { actionContext } from '../action_context.js';
import { asAction } from '../action/as_action.js';

// One navigator per bot, for the world it is in now: the guide travel asks looks the bot's up here.
const navigators = new WeakMap();

/**
 * The guide travel asks before it plans a walk (`TRAVEL_GUIDE`, library/points.js): follows the trail when this bot knows a way, and says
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
 * @param {() => {asked?: boolean|null, by?: string|null}} [options.whoAsked] - who is behind the action placing a
 *   block now, so that a block built for a player is tagged with their name
 * @returns {{memory: object, recorder: object, perception: object, navigator: object|null}}
 */
export function attachWorldMemory({ bot, rules, scope, baseDir, perceptionOptions = {}, whoAsked = () => ({}) }) {
    // The recorder and perception need each other: perception answers from what the recorder wrote,
    // and the recorder looks with perception's eyes. The recorder is made first and given its eyes after.
    let recorder = null;
    const memory = openMemory({ baseDir, scope, canWalkStraight: (a, b) => recorder.canWalkStraight(a, b) });
    // A block the bot places to stay is kept for the player who asked for it, or as its own when nobody did.
    const placement = block => {
        if (ask(bot, PLACEMENT_KIND)(block) !== 'kept') return { tag: 'placed' };
        const behind = whoAsked() ?? {};
        return { tag: 'kept', owner: behind.asked ? behind.by : null };
    };
    recorder = createRecorder({ bot, memory, placement });
    const perception = createPerception({ bot, rules, memory: recorder.view, ...perceptionOptions });
    recorder.attach(perception);
    // Travel follows the trail through the navigator. A bot without the pathfinder (a test stub) has none.
    // A remembered block stands in the way when it is solid and is not a door or gate, which opens.
    const blocksWay = name => bot.registry.blocksByName[name]?.boundingBox === 'block' && moveKindOf(name) !== 'door';
    // A way that leads deeper into a place that costs more to walk, or into one the bot's legs turned back from,
    // is left to ordinary travel, which goes round it. So is one that ends in a place the legs turned back
    // from, wherever it starts. A way blocked by someone's block is handled as their build.
    const priceAt = point => ask(bot, WAY_PRICE)(point);
    const givenUpAt = point => ask(bot, GIVEN_UP)(point);
    const isDoor = name => moveKindOf(name) === 'door';
    const ownerOf = cell => ask(bot, BLOCK_OWNER)(cell);
    // A hop that gets past a blockage on the trail goes as the trip in flight may (on foot only, say).
    const legs = pathfinderLegs(bot, { shapeMovements: movements => shapeForTrip(bot, movements) });
    const navigator = bot.pathfinder ? createNavigator({ memory, legs, blocksWay, isDoor, ownerOf, priceAt, givenUpAt }) : null;
    if (navigator) navigators.set(bot, navigator);
    else navigators.delete(bot);
    return { memory, recorder, perception, navigator };
}

/**
 * The rules of sight memory records under when it is given none: strict sight all round the bot. Only what a
 * line from its eyes reaches, in every direction, as nothing turns the bot to look. Fair play gives memory its
 * own rules, so that the two see alike.
 */
export const RECORDING_RULES = sightRules({ fov_degrees: 360 });

/** World memory, as a module of the agent (docs/framework.md). */
export const worldMemory = defineModule({
    name: 'world_memory',
    about: 'The bot remembers what it has seen: chests, places, the ground it walked',
    // The shipped settings turn world memory on, and a profile's own `world_memory` wins for its bot. A config
    // that leaves the key out gets none.
    enabled: (config, profile) => ({ ...config, ...profile }).world_memory === true,
    // The two files that only know about blocks: what a chest, a door or a crop is, and block states by name.
    shares: ['kinds.js', 'block_state.js'],
    settings: ['world_memory'],
    // Memory records under fair play's rules of sight, which it asks for as it opens a world.
    follows: ['fair_play'],
    setup,
});

/**
 * Sets world memory up on an agent by hand: a test, a live scene, a host of its own. An agent that has it
 * already is handed the handle it has. With fair play as well, on a bot already in the world, set the two up
 * together (`runTogether`, naming both): memory asks for the rules of sight as it opens a
 * world, and on such a bot it opens at once.
 *
 * The last save is made at the end of the agent's kernel, and when the bot's connection ends. An Agent comes to
 * that end on every way out of its process; a host of its own calls `kernelOf(agent).end()` before it lets its
 * process go.
 * @param {object} agent - the CE Agent, after initModes
 * @param {object} [options] - the module's options (see `setup`), and `config`, the settings to go by
 * @returns {object|null} the memory handle (also on agent.worldMemory), or null when `world_memory` is off
 */
export const installWorldMemory = (agent, options) => agent.worldMemory ?? runAlone(worldMemory, agent, options);

/**
 * Opens memory in every world and dimension the bot comes to, records what the bot sees, saves it, and adds the
 * commands that ask it. Under rules of sight another module answers (perception/points.js `SIGHT_RULES`: fair
 * play's), it records under those and its perception is the bot's (`PERCEPTION`), so that the two see alike.
 * @param {object} ctx - the module's context. Its options: `rules`, the rules of sight to record under whatever
 *   else is in force; `memoryDir`, where each world's memory is kept; `perceptionOptions`, passed on to
 *   createPerception; `saveEveryMs`
 * @returns {object} the memory handle (also on agent.worldMemory)
 */
function setup(ctx) {
    const { agent, bot, config } = ctx;
    const { rules = null, memoryDir = null, perceptionOptions = {}, saveEveryMs = 60_000 } = ctx.options;
    const worldDir = memoryDir ?? `./bots/${agent.name}/memory`;
    // Who asked for each action, taken as it starts. What it builds to keep is theirs, whoever chats while it
    // runs. Only one player plainly behind it counts: with two in the picture, or the bot's own prompting beside
    // a player's, what it builds is its own. A mode's action (a torch, say) is always the bot's own, as is
    // whatever it places outside any action.
    const actionAskers = new Map();
    askerOf(agent);
    const onActionStart = ({ action, id } = {}) => {
        if (id == null) return;
        const own = String(action ?? '').startsWith('mode:');
        actionAskers.set(id, own ? {} : askerOf(agent).soleAsker());
    };
    const onActionEnd = ({ id } = {}) => actionAskers.delete(id);
    ctx.listen(bot, 'action_start', onActionStart);
    ctx.listen(bot, 'action_complete', onActionEnd);
    // The store and the recorder are memory's own, under keys only its files hold (handle.js); code elsewhere
    // asks the handle's questions instead.
    const handle = {
        [STORE]: null, [RECORDER]: null,
        perception: null, navigator: null, scope: null, rules,
        /** Saves what the bot remembers. The timer's saves get a few milliseconds and carry on next time. */
        save({ budgetMs = 8 } = {}) {
            try {
                handle[STORE]?.save({ budgetMs });
            } catch (error) { console.warn('[world memory] Could not save what the bot remembers:', error.message); }
        },
    };
    Object.defineProperties(handle, Object.getOwnPropertyDescriptors(memoryQuestions(handle)));

    /**
     * Stops looking and saves everything. The kernel calls it when the world's stretch ends (another world is
     * opened, or the module is taken off), and it is called at the end and when the bot's connection ends.
     */
    const close = () => {
        handle[RECORDER]?.stop();
        handle.perception?.stop();
        handle.save({ budgetMs: Infinity });
    };

    // Every world and dimension has its own memory, opened when the bot comes to it, and closed by the kernel
    // when the bot leaves it. A respawn in the same one is not a new scope, and changes nothing.
    ctx.at('scope', life => {
        const scope = scopeOf(bot, config);
        // The rules of sight in force are asked for now, not at setup, so that it does not matter which module
        // was set up first. With none in force memory looks for itself, all round the bot.
        const inForce = ask(bot, SIGHT_RULES);
        handle.rules = rules ?? inForce ?? RECORDING_RULES;
        handle.scope = scope;
        // Memory kept under this world's old name (scopes once included the address) is brought along.
        adoptFormerScope(worldDir, scope, { isFormer: old => isFormerScope(old, scope), say: note => console.log(`[world memory] ${note}`) });
        const { memory, recorder, perception, navigator } = attachWorldMemory({ bot, rules: handle.rules, scope, baseDir: worldDir, perceptionOptions,
            whoAsked: () => actionAskers.get(actionContext(bot)?.id) ?? {} });
        Object.assign(handle, { [STORE]: memory, [RECORDER]: recorder, perception, navigator });
        recorder.start();
        handle.perception.start();
        life.own(close);
        // Under rules in force, what memory perceives is what the bot perceives.
        if (inForce) life.provide(PERCEPTION, perception);
    });

    const saveTimer = ctx.every(saveEveryMs, () => handle.save());
    saveTimer.unref?.();
    // The end of the bot, and the end of the process, which comes without it when the agent is told to stop.
    ctx.listen(bot, 'end', close);
    ctx.at('end', close);

    // Every way of opening a container block goes through the bot's openBlock, so one observer of it sees them
    // all, and tells whichever recorder is open now.
    ctx.observe(OPEN_BLOCK, ({ outcome, args, result }) => {
        if (outcome === 'done') handle[RECORDER]?.opened(args[0], result);
    });

    // What the bot noticed along the way is told in passing, once.
    ctx.register(NEWS, { name: 'world_memory', fresh: () => newsOf(handle[STORE], handle[RECORDER]) });

    // The model's ways to ask what the bot remembers (memory's !recall passes the questions put as a spot on to the
    // map's !mapRecall), and its places. A told place is one a player told the bot of: only a player can tell (the
    // model acting on its own idea can't make one up), and the place records who said so (turn/asker.js).
    for (const command of memoryList) ctx.register(COMMANDS, command);
    ctx.register(COMMANDS, goToPlaceCommandSpec, { action: true });
    // A waypoint a player shares from a map mod is them telling where a place is: saved at once, answered in a
    // line of chat, and noted for the model, with no model call to read it.
    takeWaypoints(ctx, (player, waypoint) => {
        const reply = tellWaypoint({ memory: handle[STORE], here: agent.bot?.entity?.position, scope: handle.scope,
            baseDir: worldDir, player, waypoint });
        if (!reply) return false;
        try { agent.openChat?.(reply); } catch { /* chat may not be ready yet */ }
        return true;
    });
    // Saved places (!rememberHere, !goToRememberedPlace) live in world memory, as places, over the agent's own bank.
    if (agent.memory_bank) ctx.provide(SAVED_PLACES, placeBank(() => handle[STORE], agent.memory_bank));
    // What a trip routed over Cartography's map asks of memory: places on the way, bridges, how it ended.
    ctx.provide(ROUTE_MEMORY, routeMemory(() => handle[STORE]));
    // What a search that found none says of the ones the bot remembers. Of chests, only the ones it may take from, and of
    // fields the ones it may pick.
    const mayTake = chest => !chestRefusal(bot, chest, 'take');
    const mayPick = plant => !ask(bot, BLOCK_OWNER)(plant);
    const chestOwnerOf = chest => ask(bot, CHEST_OWNERS)(chest);
    const fieldOwnerOf = field => ask(bot, FIELD_OWNERS)(field);
    ctx.provide(LAST_SEEN, (what, options) => {
        const memory = handle[STORE], here = bot.entity?.position;
        return memory && here ? lastSeenText(memory, here, what, { ...options, mayTake, mayPick, chestOwnerOf, fieldOwnerOf }) : null;
    });
    // And a look round, of what it saw standing there.
    ctx.intercept(LOOK_ROUND, 'places', (next, look) => {
        const memory = handle[STORE], here = bot.entity?.position;
        const landmarks = memory && here ? landmarksText(memory, here, look.since) : null;
        return landmarks ? [landmarks, ...next(look)] : next(look);
    });
    // What Cartography's map is fed where the server's own chunks may not be sent: what the bot has seen.
    ctx.provide(MAP_SOURCE, new MemoryColumns({ getMemory: () => handle[STORE] }));

    // What it remembers round the bot, drawn on the MindServer page while its map is open there.
    ctx.register(PAGE_REQUESTS, { name: 'memory_map', async answer(_agent, { radius, cut = false } = {}) {
        const memory = handle[STORE], here = bot.entity?.position;
        if (!memory || !here) throw new Error('The bot is not in the world yet.');
        const picture = await fromAbove(memory, here, { radius: Number(radius), top: cut === true ? Math.floor(here.y) + 1 : null,
            minY: bot.game?.minY, height: bot.game?.height });
        return { ...picture, bot: { x: here.x, y: here.y, z: here.z, yaw: bot.entity.yaw ?? 0 }, dimension: bot.game?.dimension ?? null };
    } });

    agent.worldMemory = handle;
    ctx.own(() => { if (agent.worldMemory === handle) delete agent.worldMemory; });
    ctx.provide(WORLD_MEMORY, handle);
    // Travel asks for a way the bot knows before it plans a walk: its trail, once a world is open.
    ctx.provide(TRAVEL_GUIDE, guide);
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

// !goToPlace: an action, as walking is. After arriving at a told spot it lets the look-around the arrival
// started finish, so the place is checked against what the bot saw there.
const goToPlaceCommandSpec = {
    name: '!goToPlace',
    description: 'Go to a place you know by name: one you found, named, or were told of (see !places). A told place is confirmed once you see it.',
    params: { 'name': { type: 'string', description: 'The name of the place.' } },
    perform: asAction('goToPlace', async (agent, name) => {
        const { arrived, text } = await goToPlace(agent, name, {
            goTo: walkToSpot,
            settle: async () => {
                // The look-around starts on the recorder's next slice after the bot stops; give it that, then let it finish.
                await new Promise(r => setTimeout(r, 400));
                const recorder = recorderOf(agent);
                for (let waited = 0; recorder?.busy && waited < 5000 && !agent.bot.interrupt_code; waited += 100) await new Promise(r => setTimeout(r, 100));
            },
        });
        skills.log(agent.bot, text);
        return arrived;
    }),
};

/**
 * Saved places, kept in world memory: memory's answer to `SAVED_PLACES` (src/agent/points.js). It offers the five
 * calls of Mindcraft-CE's MemoryBank (the name-to-position map behind !rememberHere and !goToRememberedPlace), so
 * the commands and the save files work the same on either. A name saved here becomes a place: it gets the trail
 * crumb the bot stood on, shows up in !places, and can be asked about with !recall.
 *
 * The original bank is kept underneath. It still holds everything, so turning world memory off loses
 * nothing, and it answers on its own while no world is open (before the first spawn).
 *
 * @param {() => object|null} getMemory - the open memory, or null
 * @param {object} bank - the agent's own MemoryBank, which is kept underneath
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
