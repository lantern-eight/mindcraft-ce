// SPDX-License-Identifier: CC0-1.0
// Builds a plan, a stretch at a time, and says how far it is.
//
//   standing(bot, cells)         what of a plan stands already, as far as the bot has seen
//   needs(bot, cells)            what it takes, and what of that isn't in the bag
//   buildStretch(bot, cells)     clears and places up to MOST_AT_ONCE blocks of it
//
// Nothing is kept of what was built: each call looks at what stands there and does the rest. So a build goes on after a
// fight, a night, a restart, a trip for more planks or a creeper, from wherever it is by then. Only what the bot has
// seen counts as standing (fair play answers for that), and each block goes in by `placeBlock`, with its walking,
// its looking and good neighbor's rules.
import Vec3 from 'vec3';
import * as skills from '../library/skills.js';
import * as mc from '../../utils/mcdata.js';
import { assertActionOwner } from '../action_context.js';
import { editionOf } from '../edition/index.js';
import { ask } from '../framework/index.js';
import { kindOf } from '../memory/kinds.js';
import { PROTECTOR } from '../neighbor/points.js';
import { isTurned, placedStates, sidesFor } from '../library/turned_blocks.js';
import { lookFirst } from '../library/look_first.js';
import { worldQueries } from '../library/world_queries.js';
import { otherHalf } from '../commands/tools/stateful_place_block.js';
import { beside, keyOf } from './plan.js';
import { attempt, climbTo, climbedOn, digOut, GoalPerch, holdInSight } from './climb.js';
import { lookOver } from './look_over.js';
import { farFirst, layers, topFirst } from './order.js';

export const MOST_AT_ONCE = 150;
const FAILS_IN_A_ROW = 6;     // then something is wrong that the next block won't mend
const TRIES = 2;              // of one block in one stretch
const PASSES = 3;             // over the whole plan in one stretch, for what is found on the way
const TAKE_DOWNS = 4;         // rounds of taking down what was climbed on
const BLOWN_THROUGH = new Set(['water', 'lava', 'grass', 'short_grass', 'tall_grass', 'snow', 'dead_bush', 'fern', 'vine']);
const LIQUIDS = new Set(['water', 'lava', 'bubble_column']);
const SIDES = beside({ x: 0, y: 0, z: 0 }).map(({ x, y, z }) => new Vec3(x, y, z));

const at = cell => new Vec3(cell.x, cell.y, cell.z);
const cheats = bot => Boolean(bot.modes?.isOn?.('cheat'));
const isAirCell = cell => cell.name === 'air';
// A plan's names are the game's or Java's; the block and the item that places it have the game's (readPlan refuses the rest).
const blockOf = (bot, name) => mc.blockToPlace(bot.registry, name)?.block ?? name;
const itemOf = (bot, name) => mc.blockToPlace(bot.registry, name)?.item ?? name;
/** The block at a spot as the bot last saw it, or null for one it hasn't seen. */
export const seenAt = (bot, cell) => {
    const queries = worldQueries(bot);
    return (queries.believedAt ?? queries.blockAt)(bot, at(cell));
};
/** Whether a block is one that another can be built off. */
export const isBody = block => Boolean(block) && !mc.isAir(block.name) && !BLOWN_THROUGH.has(mc.javaNameOf(block.name));

/** The block a plan names stands there, as the bot remembers it, but not which way it is turned. Good until it is seen. */
export const UNSURE = 'unsure';
/** A spot that is to be open holds water or lava, which can't be dug out. */
export const WET = 'wet';

// Memory keeps the kind of an ordinary block and not how it is turned, so what the bot saw of the plans' own is kept here.
const turnsSeen = new WeakMap(); // bot -> spot -> { name, states }
/** How the block at a spot of the plan is turned: as it is seen now or was last, or null when that isn't known. */
function statesAt(bot, cell, block) {
    if (!turnsSeen.has(bot)) turnsSeen.set(bot, new Map());
    const seen = turnsSeen.get(bot), key = keyOf(cell);
    if (block.rememberedAt !== undefined && block.stateRemembered === false) {
        const last = seen.get(key);
        return last?.name === block.name ? last.states : null;
    }
    const states = editionOf(bot.registry).builderProps(block);
    seen.set(key, { name: block.name, states });
    return states;
}
/** The states a plan's block has to have. By hand, those it has anyway when it is placed may change after. */
const statesOf = (bot, cell) => (cheats(bot) ? cell.states : placedStates(mc.javaNameOf(blockOf(bot, cell.name)), cell.states));

/**
 * Whether a spot of the plan is as it should be. States the plan doesn't name don't count.
 * @returns {boolean|null|'unsure'|'wet'} null when the bot hasn't seen it; UNSURE and WET, which are left as they are
 */
export function isDone(bot, cell) {
    const block = seenAt(bot, cell);
    if (!block) return null;
    if (isAirCell(cell)) return mc.isAir(block.name) || (LIQUIDS.has(mc.javaNameOf(block.name)) && WET);
    if (!skills.placementMatches(block.name, blockOf(bot, cell.name))) return false;
    const wanted = Object.entries(statesOf(bot, cell));
    if (!wanted.length) return true;
    const states = statesAt(bot, cell, block);
    return states ? wanted.every(([key, value]) => String(states[key]) === value) : UNSURE;
}

/** How a plan stands: how many of its blocks are there, which are left, and how many of its open spots hold a liquid. */
export function standing(bot, cells) {
    const is = new Map(cells.map(cell => [cell, isDone(bot, cell)])), left = cells.filter(cell => !is.get(cell));
    const blocks = cells.filter(cell => !isAirCell(cell)).length, toPlace = left.filter(cell => !isAirCell(cell));
    // Only what is known to stand in the way is counted as something to dig out.
    const inTheWay = left.filter(cell => { const block = seenAt(bot, cell); return isAirCell(cell) ? block !== null : isBody(block); });
    return { blocks, placed: blocks - toPlace.length, left, toPlace, inTheWay: inTheWay.length, wet: cells.filter(cell => is.get(cell) === WET).length };
}

/** The items these blocks take, and how many of each aren't in the bag: item -> count. */
export function needs(bot, cells) {
    const total = {}, missing = {};
    for (const { name } of cells) {
        if (name === 'air') continue;
        const item = itemOf(bot, name);
        total[item] = (total[item] ?? 0) + 1;
    }
    const free = (bot.game?.gameMode === 'creative' || cheats(bot)) && !bot.restrict_to_inventory;
    for (const [item, count] of Object.entries(total)) {
        const have = bot.inventory.items().filter(held => held.name === item).reduce((sum, held) => sum + held.count, 0);
        if (!free && have < count) missing[item] = count - have;
    }
    return { total, missing };
}

/** Whether the building is higher than the bot reaches from the ground, and it has nothing to climb on. */
export function needsClimbing(bot, cells) {
    const heights = cells.filter(cell => !isAirCell(cell)).map(({ y }) => y), movements = bot.pathfinder?.movements;
    return Math.max(...heights) - Math.min(...heights) > 1 && Boolean(movements?.getScaffoldingItem) && !cheats(bot) && !movements.getScaffoldingItem();
}

/** The sides this block can be placed against, for the way it is to be turned. */
function sidesOf(bot, cell) {
    const name = mc.javaNameOf(blockOf(bot, cell.name));
    return isTurned(name, cell.states) ? sidesFor(name, cell.states, cell, SIDES, editionOf(bot.registry).turning()).map(({ d }) => d) : SIDES;
}

/** Whether there may be something to place this block against: a neighbor that would do, or one the bot hasn't seen. */
const hasHold = (bot, cell) => sidesOf(bot, cell).some(d => { const block = seenAt(bot, at(cell).plus(d)); return !block || isBody(block); });

/** Whether the bot sees something to place this block against, once it has turned to it. */
async function seesHold(bot, cell) {
    const sides = sidesOf(bot, cell);
    if (holdInSight(bot, cell, sides, isBody)) return true;
    await bot.lookAt(at(cell).offset(0.5, 0.5, 0.5));
    assertActionOwner(bot);
    return holdInSight(bot, cell, sides, isBody);
}

/** Sets one block with a command, both halves of a door or a bed. */
async function setByCommand(bot, cell) {
    const name = blockOf(bot, cell.name);
    const written = states => (Object.keys(states).length ? `${name}[${Object.entries(states).map(pair => pair.join('=')).join(',')}]` : name);
    const other = otherHalf(name, cell.states, cell.x, cell.y, cell.z);
    const fill = ({ x, y, z }, states) => skills.fillBlocks(bot, written(states), x, y, z, x, y, z);
    if (!await fill(cell, other?.ownStates ?? cell.states)) return false;
    return !other || await fill(other.pos, other.states);
}

/**
 * Builds on, up to `most` blocks placed or dug out.
 * @param {object} bot
 * @param {object[]} cells - the plan's, from cellsOf
 * @param {{most?: number, by?: string|null}} [options] - by: the player who asked for the building
 * @returns {Promise<{placed: number, dug: number, failed: {cell: object, why: string}[], climbed: object[], stopped: 'enough'|'stuck'|'interrupted'|null}>}
 *   climbed: the blocks it climbed on that still stand; stopped: why it ended before it had tried everything it has the blocks for
 */
export async function buildStretch(bot, cells, { most = MOST_AT_ONCE, by = null } = {}) {
    const count = { placed: 0, dug: 0 }, failed = new Map(), tries = new Map();
    let inARow = 0, stopped = null;
    const isFlimsy = name => bot.registry.blocksByName[blockOf(bot, name)]?.boundingBox === 'empty';
    const carried = name => !(itemOf(bot, name) in needs(bot, [{ name }]).missing);

    /**
     * Climbs to where the bot looks down on the spot, when that is over its head, or when the block wouldn't go in from
     * where it stood: then higher, to see over what stands round the spot.
     */
    const getUpTo = async cell => {
        const again = tries.get(cell) > 1;
        if ((!again && cell.y < Math.floor(bot.entity.position.y) + 2) || await seesHold(bot, cell)) return;
        // Not where the plan has a block to come over the bot's feet: it would be in the way there, or shut in.
        const roofed = new Map();
        for (const other of cells) {
            if (other === cell || isAirCell(other) || isDone(bot, other)) continue;
            const column = `${other.x},${other.z}`;
            roofed.set(column, Math.max(roofed.get(column) ?? -Infinity, other.y));
        }
        const keepOff = (x, y, z) => roofed.get(`${x},${z}`) >= y;
        const above = again ? 1 : -1;
        if (!await climbTo(bot, new GoalPerch(cell, above, keepOff)) && !bot.interrupt_code) await climbTo(bot, new GoalPerch(cell, above));
    };

    /** Does one spot. Returns whether it is right now. What the skill said on the way is kept only when it failed. */
    const doOne = async (cell, kind) => {
        const said = bot.output ?? '';
        tries.set(cell, (tries.get(cell) ?? 0) + 1);
        const { x, y, z } = cell;
        let ok, stood = false, unseen = null;
        if (kind === 'dug') ok = await digOut(bot, cell);
        else if (cheats(bot)) ok = await setByCommand(bot, cell);
        else {
            await getUpTo(cell);
            unseen = (await lookFirst(bot, at(cell), skills.goToGoal)).reason;
            stood = isDone(bot, cell) === true; // now that it is seen
            ok = stood || (!unseen && await attempt(bot, () => skills.placeBlock(bot, cell.name, x, y, z, 'bottom', false, statesOf(bot, cell))));
        }
        assertActionOwner(bot);
        const why = unseen ?? (bot.output ?? '').slice(said.length).trim().split('\n').at(-1);
        bot.output = said;
        if (ok) { if (!stood) count[kind]++; inARow = 0; failed.delete(cell); isDone(bot, cell); } // asked while it is in sight, which way it is turned is kept
        else if (!bot.interrupt_code) { inARow++; failed.set(cell, { cell, why }); }
        if (bot.interrupt_code) stopped = 'interrupted';
        else if (kind === 'placed' && inARow >= FAILS_IN_A_ROW) stopped = 'stuck';
        else if (count.placed + count.dug >= most) stopped = 'enough';
        return ok;
    };

    const began = Date.now(), start = bot.entity.position.floored(), climbed = climbedOn(bot, cells, { seenAt, isDone });
    /**
     * Takes down what the bot climbed on, all of it or what stands under some of the plan's blocks to come. It gets down
     * first, while there is still a way down.
     */
    const takeDown = async (under = null) => {
        const roofed = under && new Set(under.map(({ x, z }) => `${x},${z}`)), said = bot.output ?? '';
        const inTheWay = () => climbed.left().filter(({ x, z }) => !roofed || roofed.has(`${x},${z}`));
        // More than once: the walk down may put a step of its own, and one may only be in sight once another is gone.
        for (let round = 0; round < TAKE_DOWNS && !stopped; round++) {
            const high = bot.entity.position.y > start.y + 1;
            if (!inTheWay().length && (under || !high)) break;
            if (high) await skills.goToPosition(bot, start.x, start.y, start.z, 2);
            for (const spot of inTheWay()) {
                if (bot.interrupt_code) { stopped = 'interrupted'; break; }
                await climbed.takeDown(spot);
                assertActionOwner(bot);
            }
        }
        bot.output = said;
    };

    // What stands where the plan has air: only what the bot sees there, and what it comes to see as it digs. Where it may
    // not dig, or can't, the rest is built all the same.
    const clear = async () => {
        inARow = 0;
        for (let dug = -1; count.dug > dug && !stopped;) {
            dug = count.dug;
            for (const cell of topFirst(cells.filter(isAirCell), bot.entity.position)) {
                if (stopped || inARow >= FAILS_IN_A_ROW) break;
                if (isDone(bot, cell) === false && (tries.get(cell) ?? 0) < TRIES) await doOne(cell, 'dug');
            }
        }
        inARow = 0;
    };

    /** Places what of these can be placed, over and over while it gets somewhere. Returns what is left. */
    const place = async some => {
        let left = some;
        for (let placed = -1; count.placed > placed && left.length && !stopped;) {
            placed = count.placed;
            const later = [];
            for (const cell of farFirst(left, bot.entity.position)) {
                if (stopped) { later.push(cell); continue; }
                if (isDone(bot, cell)) continue;
                if (!carried(cell.name)) continue; // the summary says what is short
                if ((tries.get(cell) ?? 0) >= TRIES) continue;
                if ((!cheats(bot) && !hasHold(bot, cell)) || !await doOne(cell, 'placed')) later.push(cell);
            }
            left = later;
        }
        return left;
    };

    const build = async () => {
        await clear();
        // A block whose hold comes with a layer above it waits for that one.
        let waiting = [];
        for (const layer of layers(cells.filter(cell => !isAirCell(cell)), isFlimsy)) {
            if (stopped) break;
            const next = layer.filter(cell => !isDone(bot, cell));
            if (next.length) await takeDown(next);
            waiting = await place([...waiting, ...layer]);
        }
        await takeDown();
        // With all of it standing, what failed on the way may be in sight now.
        tries.clear();
        if (!stopped && failed.size) {
            await place([...failed.keys()].filter(cell => !isAirCell(cell)));
            await clear();
            await takeDown();
        }
    };

    /** Whether something is left that could be done and wasn't tried: a hole the bot came to see after it had passed it. */
    const isLeft = () => standing(bot, cells).left.some(cell => !failed.has(cell)
        && (isAirCell(cell) ? isDone(bot, cell) === false : carried(cell.name) && (cheats(bot) || hasHold(bot, cell))));

    /** Whether a block is known only from before this call, or not which way it is turned. */
    const needsLook = cell => { const { rememberedAt } = seenAt(bot, cell) ?? {}; return isDone(bot, cell) === UNSURE || (rememberedAt !== undefined && rememberedAt < began); };

    // What the bot itself put where the plan has something else gives way to it: its torch, a wall of an older plan. Not
    // what it built for another player, nor what may hold things.
    const planned = new Map(cells.map(cell => [keyOf(cell), cell]));
    const giveWay = ask(bot, PROTECTOR)?.permit(({ x, y, z, name, own, owner }) => {
        const cell = own && (!owner || owner === by) && kindOf(name) !== 'container' && planned.get(keyOf({ x, y, z }));
        return cell && isDone(bot, cell) === false ? { ok: true } : null;
    });

    try {
        for (let pass = 0; pass < PASSES && !stopped; pass++) {
            await build();
            // Before it is called finished, what the bot only remembers is looked at again.
            if (!stopped && !standing(bot, cells).left.length) await lookOver(bot, cells.filter(cell => !isAirCell(cell)), needsLook);
            if (bot.interrupt_code) stopped = 'interrupted';
            if (stopped || !isLeft()) break;
        }
        await takeDown();
    } finally {
        climbed.stop();
        giveWay?.();
    }
    return { ...count, failed: [...failed.values()], climbed: climbed.left(), stopped };
}
