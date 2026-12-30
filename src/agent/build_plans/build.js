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
import { clickGives, clickPoint, isTurned, placedStates, sidesFor } from '../library/turned_blocks.js';
import { lookFirst } from '../library/look_first.js';
import { worldQueries } from '../library/world_queries.js';
import { otherHalf } from '../commands/tools/stateful_place_block.js';
import { isNaturalTerrain, isTrunk } from '../library/natural_blocks.js';
import { reportSkillProgress } from '../skill_progress.js';
import { beside, keyOf, undersideOf } from './plan.js';
import { attempt, buildingNothing, climbTo, climbedOn, digOut, holdInSight, placesToDig, toClimbOn, walkAsBuilder } from './climb.js';
import { lookOver } from './look_over.js';
import { alongFromFar, farFirst, layers, topFirst } from './order.js';
import { coveredBy, fits, GoalDown, GoalStand, standsFor, wayOut } from './stand.js';

export const MOST_AT_ONCE = 150;
const TRIES = 2;              // of one block in one stretch
const UNCOVERED = 2;          // blocks taken away to get at a spot that is shut in
const TO_COME = 4;            // what it pays to put a step where the plan wants a block that isn't there yet
const NEVER = 100, OWN_PRICE = 30; // what a walk pays to dig out a block of the building: more than any way round it, but a bot that is shut in gets out
const BREAKS = /glass|(^|_)ice$|leaves$/; // what is dug out of a wall and doesn't come back into the bag
const EASIEST = 24;           // places to stand, those with the least of a tree to cut, that will do for one spot
const STANDS = 3;             // places to stand that are gone to for one try
const FAILS_IN_A_ROW = 6;     // of blocks that failed for good: then something is wrong that the next block won't mend
const UP_HERE = 3;            // blocks: what is this far under the bot's feet it gets at better from below
const FAR_BELOW = 6;          // blocks under the bot's feet: more than from the ridge of a roof to its eaves
const FIRST_FAILS = 3;        // this many that may still go in the second time weigh as much as one of those
const HEADROOM = 1;           // blocks over the feet that stay open where the bot stands to build: its own head
const PASSES = 3;             // over the whole plan in one stretch, for what is found on the way
const BLOWN_THROUGH = new Set(['water', 'lava', 'grass', 'short_grass', 'tall_grass', 'snow', 'dead_bush', 'fern', 'vine']);
const LIQUIDS = new Set(['water', 'lava', 'bubble_column']);
const SIDES = beside({ x: 0, y: 0, z: 0 }).map(({ x, y, z }) => new Vec3(x, y, z));

const at = cell => new Vec3(cell.x, cell.y, cell.z);
const cheats = bot => Boolean(bot.modes?.isOn?.('cheat'));
const isAirCell = cell => cell.name === 'air';
/** Whether a block is the land's own, which gives way to a building: ground, plants, a tree. Good neighbor still says whose. */
const isLand = block => { const name = mc.javaNameOf(block.name); return isNaturalTerrain(name) || isTrunk(name) || /_leaves$/.test(name); };
// A plan's names are the game's or Java's; the block and the item that places it have the game's (readPlan refuses the rest).
const blockOf = (bot, name) => mc.blockToPlace(bot.registry, name)?.block ?? name;
const itemOf = (bot, name) => mc.blockToPlace(bot.registry, name)?.item ?? name;
/** The block at a spot as the bot last saw it, or null for one it hasn't seen. */
export const seenAt = (bot, cell) => {
    const queries = worldQueries(bot);
    return (queries.believedAt ?? queries.blockAt)(bot, at(cell));
};
/** Whether a block has to go before another can be placed in its spot. */
const isTaken = block => Boolean(block) && !mc.isAir(block.name) && !BLOWN_THROUGH.has(mc.javaNameOf(block.name));
/** Whether a block is one that another can be built off, and that hides what is behind it. A torch does neither. */
export const isBody = block => isTaken(block) && block.boundingBox !== 'empty';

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
    // Inside a building only the land has to go. What someone put there stays, and a spot in a wall's hollow may never be seen.
    if (cell.inside && (!block || (!isLand(block) && !LIQUIDS.has(mc.javaNameOf(block.name))))) return true;
    if (!block) return null;
    if (cell.half && (LIQUIDS.has(mc.javaNameOf(block.name)) || skills.placementMatches(block.name, blockOf(bot, cell.half)))) return true;
    if (isAirCell(cell)) return mc.isAir(block.name) || (LIQUIDS.has(mc.javaNameOf(block.name)) && WET);
    if (!skills.placementMatches(block.name, blockOf(bot, cell.name))) return false;
    const wanted = Object.entries(statesOf(bot, cell));
    if (!wanted.length) return true;
    const states = statesAt(bot, cell, block);
    return states ? wanted.every(([key, value]) => String(states[key]) === value) : UNSURE;
}

/** Whether a spot of the plan holds some other block than the plan's, and not the land's. How it is turned makes no difference. */
export function holdsAnother(bot, cell) {
    const block = seenAt(bot, cell);
    return isTaken(block) && !isLand(block) && !skills.placementMatches(block.name, blockOf(bot, cell.name));
}

/** Whether the bot hasn't seen a spot and knows of nothing open beside it, as the floor under a wall. A hole there would show it. */
export const isShutIn = (bot, cell) => !seenAt(bot, cell) && beside(cell).every(spot => { const block = seenAt(bot, spot); return !block || isBody(block); });

/**
 * How a plan stands: how many of its blocks are there, which are left, and how many of its open spots hold a liquid. With nothing
 * else left, spots that are to be open and that the bot never saw, as under a roof, are told of (`hidden`) and hold nothing up.
 */
export function standing(bot, cells) {
    const is = new Map(cells.map(cell => [cell, isDone(bot, cell)])), isHidden = cell => isAirCell(cell) && is.get(cell) === null;
    const notRight = cells.filter(cell => !is.get(cell)), left = notRight.every(isHidden) ? [] : notRight;
    const blocks = cells.filter(cell => !isAirCell(cell)).length, toPlace = left.filter(cell => !isAirCell(cell));
    // Only what is known to stand in the way is counted as something to dig out.
    const inTheWay = left.filter(cell => { const block = seenAt(bot, cell); return isAirCell(cell) ? block !== null : isTaken(block); });
    return { blocks, placed: blocks - toPlace.length, left, toPlace, inTheWay: inTheWay.length, wet: cells.filter(cell => is.get(cell) === WET).length, hidden: notRight.length - left.length };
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

/** The sides this block can be placed against, for the way it is to be turned: the steps to its neighbors, and what to click there. */
function sidesOf(bot, cell) {
    const name = mc.javaNameOf(blockOf(bot, cell.name)), wanted = statesOf(bot, cell);
    if (!isTurned(name, wanted)) return SIDES.map(d => { const face = { x: -d.x, y: -d.y, z: -d.z }; return { d, face, point: clickPoint(at(cell).plus(d), face) }; });
    return sidesFor(name, wanted, cell, SIDES, editionOf(bot.registry).turning()).map(side => ({ ...side, exact: true, gives: eye => clickGives(name, wanted, eye, side) }));
}

/** Whether there is something to place this block against: null when only a neighbor the bot hasn't seen would do. */
function holdOf(bot, cell) {
    const beside = sidesOf(bot, cell).map(({ d }) => seenAt(bot, at(cell).plus(d)));
    return beside.some(isBody) || (beside.some(block => !block) ? null : false);
}

const DEEPEST = 8; // blocks: a foundation goes no deeper, and a building that hangs higher is a bridge or a tree house
/**
 * What is open under a building's lowest layer, down to the ground, as far as the bot has seen it. A hollow that is shut in
 * on every side, as one under a floor that stands already, is left out: nobody sees it, and nobody gets at it.
 * @param {string|null} [name] - the block a foundation is of: where it stands already counts too
 * @returns {{x: number, y: number, z: number}[]}
 */
export function openUnder(bot, cells, name = null) {
    const open = new Map(), isIt = block => name && skills.placementMatches(block.name, blockOf(bot, name));
    for (const { x, y, z } of undersideOf(cells)) {
        const under = [];
        for (let deep = 1; deep <= DEEPEST; deep++) {
            const spot = { x, y: y - deep, z }, block = seenAt(bot, spot);
            if (!block || (isBody(block) && !isIt(block))) { for (const each of under) open.set(keyOf(each), each); break; }
            under.push(spot);
        }
    }
    // From the open spots that something open lies beside, on through those that join them.
    const reached = new Set(), isOpen = spot => { const block = seenAt(bot, spot); return Boolean(block) && !isBody(block); };
    const next = [...open.values()].filter(spot => isOpen(spot) && beside(spot).some(other => !open.has(keyOf(other)) && isOpen(other)));
    while (next.length) {
        const spot = next.pop();
        if (reached.has(keyOf(spot))) continue;
        reached.add(keyOf(spot));
        next.push(...beside(spot).map(other => open.get(keyOf(other))).filter(other => other && isOpen(other)));
    }
    return [...open.values()].filter(spot => reached.has(keyOf(spot)) || !isOpen(spot));
}

/** Whether the bot sees something to place this block against, once it has turned to it. */
async function seesHold(bot, cell) {
    const sides = sidesOf(bot, cell).map(({ d }) => d);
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
    if (!other) return await fill(cell, cell.states);
    // A bed's head goes first: Bedrock puts the foot to it, and makes a head of a foot that comes alone. And both halves are set,
    // whatever the bot makes of the first: with only the lower half of a door there, nobody would ask for the upper one.
    const halves = [[cell, other.ownStates], [other.pos, other.states]].sort(([, { part }]) => (part === 'head' ? -1 : 0));
    let set = true;
    for (const [spot, states] of halves) set = await fill(spot, states) && set;
    return set;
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
    let inARow = 0, stopped = null, inHand = null, givesWay = null; // inHand: the spot it works on; givesWay: that of a block it takes out to get at another
    const planned = new Map(cells.map(cell => [keyOf(cell), cell])), byColumn = Map.groupBy(cells, ({ x, z }) => `${x},${z}`);
    const isFlimsy = name => bot.registry.blocksByName[blockOf(bot, name)]?.boundingBox === 'empty';
    const carried = name => !(itemOf(bot, name) in needs(bot, [{ name }]).missing);

    /**
     * Whether the block goes right over one the bag has nothing for. It waits: a roof over a gap in the layer below would shut
     * that in, and nobody would get at it any more.
     */
    const isOverGap = ({ x, y, z }) => {
        const under = planned.get(keyOf({ x, y: y - 1, z }));
        return Boolean(under) && !isAirCell(under) && !isFlimsy(under.name) && !isDone(bot, under) && !carried(under.name);
    };

    const isShut = (x, y, z) => isBody(seenAt(bot, { x, y, z }));
    /** Digs out what is in a spot, from where it can be seen and reached. */
    const digUp = spot => digOut(bot, spot, cheats(bot) ? null : isShut);
    /** Whether a side of what is in a spot is open. What lies deeper waits until that is dug out which covers it. */
    const canDig = cell => { if (cheats(bot)) return true; const { here, stands } = placesToDig(bot, cell, isShut); return here || stands.size > 0; };

    /**
     * Whether a block placed from there would shut the bot in, as one that closes the last gap in a roof from under it: it would
     * dig its way out through that very block.
     */
    const shutsIn = cell => {
        const isWall = (x, y, z) => isShut(x, y, z) && !/door$|_gate$/.test(seenAt(bot, { x, y, z }).name);
        const [before, after] = [() => wayOut(cells, isWall), () => wayOut(cells, (x, y, z) => (x === cell.x && y === cell.y && z === cell.z) || isWall(x, y, z))].map(find => { let out; return (...at) => (out ??= find())(...at); });
        const isRoofed = (x, y, z) => byColumn.get(`${x},${z}`)?.some(other => other.y > y && !isAirCell(other) && isShut(other.x, other.y, other.z)) ?? false;
        return isFlimsy(cell.name) || /door$|_gate$/.test(cell.name) ? () => false : (x, y, z) => isRoofed(x, y, z) && !after(x, y, z) && before(x, y, z);
    };

    /** What is known of a spot: the sides to place against, and the places to stand from where the bot sees one. */
    const waysTo = cell => {
        const isBlocked = isShut, isTrap = shutsIn(cell), feet = bot.entity.position.floored();
        const known = sidesOf(bot, cell).filter(({ d }) => isBody(seenAt(bot, at(cell).plus(d))));
        // With nothing known to build off, the spot itself is what the bot goes to look at.
        const sides = known.length ? known : [{ point: at(cell).offset(0.5, 0.5, 0.5) }];
        const here = fits(cell, sides, bot.entity.position, { isBlocked }) && !isTrap(feet.x, feet.y, feet.z);
        const stands = () => {
            // Best where the plan has nothing to come right over the bot's feet, where it would be in the way or shut in, nor
            // under them, where what it climbed on would have to go again. A roof far above is no matter yet, so a tower
            // is built from inside it. Else anywhere. With no such place, one will do that is right in the middle of its cell only,
            // as for the corner of an eave over a bank.
            const toCome = Map.groupBy(cells.filter(other => other !== cell && !isAirCell(other) && !isDone(bot, other)), ({ x, z }) => `${x},${z}`);
            const keepOff = (x, y, z) => toCome.get(`${x},${z}`)?.some(other => other.y >= y - 1 && other.y <= y + HEADROOM) ?? false;
            const found = [(...at) => keepOff(...at) || isTrap(...at), isTrap].map(off => standsFor(cell, sides, { isBlocked, keepOff: off })).filter(places => places.size);
            return found.length ? found : [standsFor(cell, sides, { isBlocked, keepOff: isTrap, tight: true })].filter(places => places.size);
        };
        return { known, here, stands };
    };

    /**
     * Takes away a block that shuts a spot in: one the bot climbed on, or else one of the plan's own, which goes back in
     * after. One that is turned, may hold things or breaks as it is dug stays. Returns whether it took one away.
     */
    const uncover = async cell => {
        const steps = new Map(climbed.left().map(step => [keyOf(step), step]));
        const beside = [...SIDES].sort((a, b) => b.y - a.y).map(d => ({ x: cell.x + d.x, y: cell.y + d.y, z: cell.z + d.z }));
        const step = beside.map(spot => steps.get(keyOf(spot))).find(Boolean);
        if (step && await climbed.takeDown(step)) return true;
        assertActionOwner(bot);
        if (isTurned(mc.javaNameOf(blockOf(bot, cell.name)), statesOf(bot, cell))) return false; // where it can be placed from is a narrower matter
        const isOpen = other => SIDES.some(d => { const block = seenAt(bot, at(other).plus(d)); return Boolean(block) && !isBody(block); });
        const own = beside.map(spot => planned.get(keyOf(spot))).find(other => other && !isAirCell(other) && isDone(bot, other) === true && isOpen(other)
            && !Object.keys(other.states).length && kindOf(other.name) !== 'container' && !BREAKS.test(other.name));
        if (!own) return false;
        givesWay = keyOf(own);
        try { return await digUp(own); } finally { givesWay = null; }
    };

    /**
     * Cuts away what hides a spot of a tree that stands against the building: leaves, and the trunk where those won't do. Returns
     * whether it got to where it cut them.
     */
    const trim = async (cell, sides) => {
        const treeAt = (x, y, z) => { const block = seenAt(bot, { x, y, z }); return block && !planned.has(keyOf({ x, y, z })) ? mc.javaNameOf(block.name) : ''; };
        const isLeaf = (...spot) => treeAt(...spot).endsWith('_leaves');
        for (const mayGo of [isLeaf, (...spot) => isLeaf(...spot) || isTrunk(treeAt(...spot))]) {
            const ways = coveredBy(cell, sides, { isBlocked: isShut, mayGo });
            if (!ways.size || !await climbTo(bot, new GoalStand(cell, new Set([...ways.keys()].slice(0, EASIEST))))) continue;
            const { x, y, z } = bot.entity.position.floored();
            for (const spot of ways.get(keyOf({ x, y, z })) ?? []) { assertActionOwner(bot); if (mayGo(spot.x, spot.y, spot.z)) await digOut(bot, spot); }
            return true;
        }
        return false;
    };

    /**
     * Goes to where the bot sees a side to place the block against, unless it stands at such a place already. Returns why not
     * when it can't: something hides every side, or there is no way to where one is seen.
     */
    const getUpTo = async cell => {
        let { known, here, stands } = waysTo(cell);
        if (here && (!known.length || await seesHold(bot, cell))) return null;
        let choices = stands();
        if (!choices.length && await trim(cell, known)) {
            assertActionOwner(bot);
            ({ known, here, stands } = waysTo(cell));
            if (here && await seesHold(bot, cell)) return null;
            choices = stands();
        }
        for (let gone = 0; !choices.length && gone < UNCOVERED && await uncover(cell); gone++) {
            assertActionOwner(bot);
            ({ known, stands } = waysTo(cell));
            choices = stands();
        }
        let isThere = false;
        for (const places of choices) for (let gone = 0; gone < STANDS && places.size; gone++) {
            if (!await climbTo(bot, new GoalStand(cell, places))) break; // no way to any of these
            isThere = true;
            if (!known.length || await seesHold(bot, cell)) return null;
            const { x, y, z } = bot.entity.position.floored();
            if (!places.delete(`${x},${y},${z}`)) return null;
        }
        const what = `${cell.name} at ${cell.x}, ${cell.y}, ${cell.z}`;
        return choices.length && !isThere ? `There is no way to where ${what} could be placed from.` : `Other blocks hide every side that ${what} could be placed against.`;
    };

    /** The way down from the building and from what the bot climbed on, and whether it is up there. */
    const wayDown = () => { const down = new GoalDown(cells, climbed.left()); return { down, high: !down.isEnd(bot.entity.position.floored()) }; };
    /**
     * Gets down the way it came up, through what it stands on, when the next spot is far below. A walk to a place to stand down
     * there would as soon build a bridge from up here to the next hill.
     */
    const getDownTo = async ({ y }) => {
        if (bot.entity.position.y - y <= FAR_BELOW) return;
        const { down, high } = wayDown();
        if (high) await buildingNothing(bot, () => climbTo(bot, down));
        assertActionOwner(bot);
    };

    /** Does one spot. Returns whether it is right now. What the skill said on the way is kept only when it failed. */
    const doOne = async (cell, kind) => {
        const said = bot.output ?? '', lastSaid = () => (bot.output ?? '').slice(said.length).trim().split('\n').at(-1);
        tries.set(cell, (tries.get(cell) ?? 0) + 1);
        const { x, y, z } = inHand = cell;
        let ok, stood = false, unseen = null;
        if (!cheats(bot)) await getDownTo(cell);
        if (kind === 'dug') ok = await digUp(cell);
        else if (cheats(bot)) ok = await setByCommand(bot, cell);
        else {
            // What fills the spot hides the sides to build against, so it goes first. Where it may not go, that is why.
            const isFull = () => isTaken(seenAt(bot, cell)) && !isDone(bot, cell);
            const empty = async () => !isFull() || await digUp(cell) || !isFull();
            let isEmpty = await empty();
            for (let gone = 0; !isEmpty && gone < UNCOVERED && !canDig(cell) && await uncover(cell); gone++) isEmpty = await empty();
            if (!isEmpty) unseen = lastSaid();
            // It looks from where it got to. A walk to anywhere near the spot may lead round the whole building, and to no better a place.
            unseen ||= await getUpTo(cell) ?? (await lookFirst(bot, at(cell), () => {})).reason;
            stood = isDone(bot, cell) === true; // now that it is seen
            if (!stood && !unseen && holdOf(bot, cell) === false) { bot.output = said; return false; } // it waits for a block beside it
            ok = stood || (!unseen && await attempt(bot, () => skills.placeBlock(bot, cell.name, x, y, z, 'bottom', false, statesOf(bot, cell))));
        }
        assertActionOwner(bot);
        inHand = null;
        const why = unseen ?? lastSaid();
        bot.output = said;
        if (ok) reportSkillProgress(bot, `${kind === 'dug' ? 'Cleared' : 'Placed'} ${cell.name} at ${x}, ${y}, ${z}.`);
        if (ok) { if (!stood) count[kind]++; inARow = 0; failed.delete(cell); isDone(bot, cell); } // asked while it is in sight, which way it is turned is kept
        else if (!bot.interrupt_code) { inARow += tries.get(cell) < TRIES ? 1 / FIRST_FAILS : 1; failed.set(cell, { cell, why }); }
        if (bot.interrupt_code) stopped = 'interrupted';
        else if (kind === 'placed' && inARow >= FAILS_IN_A_ROW) stopped = 'stuck';
        else if (count.placed + count.dug >= most) stopped = 'enough';
        return ok;
    };

    const outOfReach = new Set(); // the steps it couldn't get at
    const began = Date.now(), climbed = climbedOn(bot, cells, { seenAt, isDone, isBody });
    /**
     * Takes down what the bot climbed on, all of it or what stands under some of the plan's blocks to come. What it gets at
     * from up there goes first, and then it gets down, while there is still a way down. One it can't get at is left for the end, or until something
     * beside it is gone: each try is a search, and in a room with no way in it may never come within reach.
     */
    const takeDown = async (under = null) => {
        const roofed = under && new Set(under.map(({ x, z }) => `${x},${z}`)), said = bot.output ?? '';
        if (!under) outOfReach.clear();
        const inTheWay = () => climbed.left().filter(step => (!roofed || roofed.has(`${step.x},${step.z}`)) && !outOfReach.has(keyOf(step)));
        const left = () => inTheWay().length || (!under && wayDown().high ? 1 : 0);
        const takeOne = async (step, how) => {
            const isGone = await climbed.takeDown(step, how);
            if (isGone) for (const spot of beside(step)) outOfReach.delete(keyOf(spot));
            assertActionOwner(bot);
            if (bot.interrupt_code) stopped = 'interrupted';
            return isGone;
        };
        // Takes away what the bot gets at from up here, all but what holds it up: from the ground it would have to climb up to it again.
        const takeUpHere = async () => {
            const from = bot.entity.position.clone(), isLow = y => y < from.y - UP_HERE;
            for (let gone = 1; gone && !stopped;) {
                gone = 0;
                for (const step of farFirst(inTheWay().filter(({ y }) => !isLow(y)), from)) {
                    if (stopped || isLow(bot.entity.position.y)) return;
                    if (await takeOne(step, { aside: true })) gone++;
                }
            }
        };
        // Over and over while that takes some away: one may only be in sight once another is gone.
        const round = async climbing => {
            for (let gone = 1; gone && !stopped && left();) {
                if (wayDown().high) await takeUpHere();
                if (stopped || !left()) break;
                const { down, high } = wayDown();
                // Digging down through what it stands on, where that will do, and else over steps of its own, which go next.
                if (high && !await buildingNothing(bot, () => climbTo(bot, down))) await climbTo(bot, down);
                gone = 0;
                for (let some = inTheWay(); some.length && !stopped;) {
                    some = topFirst(some, bot.entity.position);
                    if (bot.interrupt_code) { stopped = 'interrupted'; break; }
                    if (!await takeOne(some.shift(), { climbing })) continue;
                    gone++;
                    if (!climbing || !wayDown().high) continue;
                    await takeUpHere(); // now that it is up there
                    const still = new Set(inTheWay().map(keyOf));
                    some = some.filter(step => still.has(keyOf(step)));
                }
                if (climbing) break;
            }
        };
        await round(false);
        // Walks that put nothing down do it, but for a round of others once those get no further: a last step under the eaves may
        // take another to reach. What that one leaves is reached the same way, while there is less of it each time.
        for (let before = Infinity, now = left(); now && now < before && !stopped; now = left()) {
            before = now;
            await round(true);
            await round(false);
        }
        if (!stopped) for (const step of inTheWay()) outOfReach.add(keyOf(step));
        bot.output = said;
    };

    // What stands where the plan has air: only what the bot sees there, and what it comes to see as it digs. Where it may
    // not dig, or can't, the rest is built all the same.
    // Land over a spot that is still to be built is dug out too, or the bot would never see that spot.
    const covers = cell => { const block = seenAt(bot, cell); return Boolean(block) && isLand(block) && byColumn.get(`${cell.x},${cell.z}`).some(other => other.y < cell.y && !isDone(bot, other)); };
    const clear = async () => {
        inARow = 0;
        const steps = new Set(climbed.left().map(keyOf)); // those are taken down once it is done with them
        for (let dug = -1; count.dug > dug && !stopped;) {
            dug = count.dug;
            for (const cell of topFirst(cells.filter(cell => (isAirCell(cell) || covers(cell)) && !steps.has(keyOf(cell))), bot.entity.position)) {
                if (stopped || inARow >= FAILS_IN_A_ROW) break;
                if (isDone(bot, cell) === false && (tries.get(cell) ?? 0) < TRIES && canDig(cell)) await doOne(cell, 'dug');
            }
        }
        inARow = 0;
    };

    /**
     * Places what of these can be placed, over and over while it gets somewhere. Returns what is left. What has something
     * to build off that the bot knows of goes first, so a floor over a slope grows out from the side that rests on it. What
     * may have, on a side the bot hasn't seen, is gone to and looked at when nothing else goes in.
     */
    const place = async some => {
        let left = some;
        const sweep = async sure => {
            const later = [], before = count.placed;
            for (const cell of alongFromFar(left, bot.entity.position)) {
                if (stopped || (!sure && count.placed > before)) { later.push(cell); continue; }
                if (isDone(bot, cell)) continue;
                if (!carried(cell.name) || isOverGap(cell)) continue; // the summary says what is short
                if ((tries.get(cell) ?? 0) >= TRIES) continue;
                const hold = cheats(bot) || holdOf(bot, cell);
                if (hold === false || (sure && !hold) || !await doOne(cell, 'placed')) later.push(cell);
            }
            left = later;
            return count.placed > before;
        };
        while (left.length && !stopped && (await sweep(true) || await sweep(false)));
        return left;
    };

    /**
     * Puts down a block for this one to be built off, where none stands on a side it can go against: a stair that faces its
     * wall can't be put to it, and in a row of eaves the first has no other beside it. It counts as one the bot climbed on, and
     * is taken down with those. Returns whether it stands.
     */
    const propUp = async cell => {
        const name = toClimbOn(bot)?.name;
        if (!name) return false;
        const isFree = spot => { const block = seenAt(bot, spot), other = planned.get(keyOf(spot)); return Boolean(block) && !isTaken(block) && (!other || isAirCell(other)); };
        for (const { x, y, z } of sidesOf(bot, cell).map(({ d }) => at(cell).plus(d)).filter(isFree).sort((a, b) => a.y - b.y)) {
            const prop = { x, y, z, name, states: {} };
            if (stopped || !holdOf(bot, prop)) continue;
            const stands = await doOne(prop, 'placed');
            failed.delete(prop);
            if (stands) { count.placed--; return true; }
        }
        return false;
    };

    /** Places what is left with nothing to build off, once no layer is to come that could bring it. */
    const placeBare = async some => {
        const seen = new Set(), isBare = cell => !seen.has(cell) && !isDone(bot, cell) && carried(cell.name) && !isOverGap(cell) && holdOf(bot, cell) === false;
        for (let left = some, cell; !stopped && (cell = left.find(isBare));) {
            seen.add(cell);
            if (await propUp(cell)) left = await place(left);
            else if (!stopped && !failed.has(cell)) failed.set(cell, { cell, why: `${cell.name} at ${cell.x}, ${cell.y}, ${cell.z} has nothing to build off on the sides it can go against.` });
        }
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
        if (!cheats(bot)) await placeBare(waiting);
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
        && (isAirCell(cell) ? isDone(bot, cell) === false : carried(cell.name) && !isOverGap(cell) && (cheats(bot) || holdOf(bot, cell) !== false)));

    /** Whether a block is known only from before this call, or not which way it is turned. */
    const needsLook = cell => { const { rememberedAt } = seenAt(bot, cell) ?? {}; return isDone(bot, cell) === UNSURE || (rememberedAt !== undefined && rememberedAt < began); };

    // What the bot itself put where the plan has something else gives way to it: its torch, a wall of an older plan. So does a block
    // of this plan that shuts another in, for as long as it takes that one out. Not what it built for another player, nor what may
    // hold things.
    const giveWay = ask(bot, PROTECTOR)?.permit(({ x, y, z, name, own, owner }) => {
        const cell = own && (!owner || owner === by) && kindOf(name) !== 'container' && planned.get(keyOf({ x, y, z }));
        return cell && (isDone(bot, cell) === false || keyOf(cell) === givesWay) ? { ok: true } : null;
    });

    const walkAsBefore = walkAsBuilder(bot, ({ name, position }) => {
        const cell = planned.get(keyOf(position));
        if (!cell || isAirCell(cell) || isDone(bot, cell) !== true) return 0;
        return BREAKS.test(name) ? NEVER : OWN_PRICE;
    }, ({ position: { x, y, z } }) => {
        // A step in the very spot, or on top of it, is one the block can't be placed past.
        if (inHand && x === inHand.x && z === inHand.z && (y === inHand.y || y === inHand.y + 1)) return NEVER;
        const cell = planned.get(keyOf({ x, y, z }));
        return cell && !isAirCell(cell) && !isDone(bot, cell) ? TO_COME : 0;
    });
    try {
        for (let pass = 0; pass < PASSES && !stopped; pass++) {
            await build();
            // What it dug a block out from under, as a torch on a floor, lies about there, and may be the only one it has.
            if (!stopped && Object.keys(needs(bot, standing(bot, cells).toPlace).missing).length) await attempt(bot, () => skills.pickupNearbyItems(bot));
            // Before it is called finished, what the bot only remembers is looked at again.
            if (!stopped && !standing(bot, cells).left.length) await lookOver(bot, cells.filter(cell => !isAirCell(cell)), needsLook);
            if (bot.interrupt_code) stopped = 'interrupted';
            if (stopped || !isLeft()) break;
        }
        await takeDown();
    } finally {
        climbed.stop();
        walkAsBefore();
        giveWay?.();
    }
    return { ...count, failed: [...failed.values()], climbed: climbed.left(), stopped };
}
