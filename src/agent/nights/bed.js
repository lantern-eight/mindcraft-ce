// SPDX-License-Identifier: CC0-1.0
// Sleeping in a bed the bot carries: taken to a place with room for it, put down, slept in, and picked up again.
import Vec3 from 'vec3';
import { assertActionOwner } from '../action_context.js';
import { bestWays, givesWay, isBedName, waysToLie } from '../library/bed_room.js';
import { inViewNow } from '../library/look_first.js';
import * as skills from '../library/skills.js';
import * as world from '../library/world.js';
import { javaNameOf } from '../../utils/mcdata.js';
import { kindOf } from './cells.js';
import { digOut, known, lookAbout, lookInto } from './hands.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const isBed = block => isBedName(block?.name);
/** The bed in the bag, or null. */
export const carriedBed = bot => bot.inventory.items().find(item => isBedName(item.name)) ?? null;
const bedsCarried = bot => bot.inventory.items().reduce((sum, { name, count }) => sum + (isBedName(name) ? count : 0), 0);
const FACING = { south: { x: 0, z: 1 }, west: { x: -1, z: 0 }, north: { x: 0, z: -1 }, east: { x: 1, z: 0 } };
const BY_NUMBER = ['south', 'west', 'north', 'east']; // Bedrock's `direction`
/** The two cells of a bed, the given half's first. A bed faces from its foot to its head. */
export function halvesOf(block) {
    const { x, y, z } = block.position, state = block.getProperties?.() ?? {};
    const d = FACING[state.facing ?? BY_NUMBER[state.direction]];
    if (!d) return [{ x, y, z }];
    const toOther = state.part === 'head' || Boolean(state.head_piece_bit) ? -1 : 1;
    return [{ x, y, z }, { x: x + d.x * toOther, y, z: z + d.z * toOther }];
}
/** Whether the bot sees that somebody lies in the bed at these cells. What it remembers of one out of its view may be over. */
export const isTaken = (bot, cells) => cells.map(cell => known(bot, cell)).some(block => isBed(block) && inViewNow(block)
    && (block.getProperties?.().occupied === true || Boolean(block.getProperties?.().occupied_bit)));
/** The beds the bot knows of, nearest first. Both halves of a bed are among them. */
export const bedsNear = (bot, within, count = 64) => world.getNearestBlocksWhere(bot, isBed, within, count);
/** The nearest of them, or null. */
export const bedNear = (bot, within) => bedsNear(bot, within, 1)[0] ?? null;

const AROUND = 8, UP_DOWN = 3; // blocks: how far from where it stands the bot takes its bed to a place for it
const TRIES = 3;               // places it tries
const APART = 4;               // blocks to another bed, so that each bot gets its own back into its bag
const BY_THE_BED = 2;          // blocks: how near to where it stood a bed that was taken down lies
/** The steps to every cell that near, the nearest first, without those straight over and under the bot. */
const CELLS_AROUND = (() => {
    const steps = [];
    for (let x = -AROUND; x <= AROUND; x++) for (let z = -AROUND; z <= AROUND; z++) {
        if (x || z) for (let y = -UP_DOWN; y <= UP_DOWN; y++) steps.push(new Vec3(x, y, z));
    }
    return steps.sort((a, b) => a.norm() - b.norm());
})();

/**
 * The places round the bot where its bed can go and be slept in, as far as it knows the ground: two free cells in a row, with
 * ground under both and nothing right over them, and no water in them, where the bot can't sleep on Bedrock. The nearest first,
 * then those right beside another bed, and last those with no room at the foot's end to place it from.
 * @param {object} bot
 * @param {{x: number, y: number, z: number}} here - the cell the bot stands in
 * @returns {Generator<{foot: Vec3, head: Vec3, facing: string}>}
 */
export function* bedSpots(bot, here) {
    const seen = new Map(), nameOf = block => javaNameOf(block.name);
    const blockAt = cell => { const key = `${cell}`; if (!seen.has(key)) seen.set(key, known(bot, cell)); return seen.get(key); };
    const others = bedsNear(bot, 2 * AROUND).map(({ position }) => position), isBeside = cell => others.some(bed => flat(bed, cell) < APART && Math.abs(bed.y - cell.y) <= UP_DOWN);
    const beside = [], cramped = [], isDry = cell => kindOf(blockAt(cell)) !== 'fluid';
    for (const step of CELLS_AROUND) {
        const foot = step.plus(here), block = blockAt(foot);
        if (!block || !givesWay(nameOf(block)) || !isDry(foot) || blockAt(foot.offset(0, -1, 0))?.boundingBox !== 'block') continue;
        const [best] = bestWays(waysToLie(foot, blockAt, nameOf).filter(({ head }) => isDry(head)), foot, bot.entity.position);
        if (!best?.seen || !best.sleeps || !best.stands) continue;
        const spot = { foot, head: best.head, facing: best.facing };
        if (!best.opens) cramped.push(spot); else if (isBeside(foot) || isBeside(best.head)) beside.push(spot); else yield spot;
    }
    yield* beside;
    yield* cramped;
}

/**
 * Takes the bot to a place for the bed it carries. Says so when there is none about.
 * @param {object} bot
 * @param {{x: number, y: number, z: number}} here - the cell the bot stands in
 * @param {(text: string) => void} say
 * @returns {Promise<{foot: Vec3, head: Vec3, facing: string}|null>}
 */
export async function goToSpot(bot, here, say) {
    await lookAbout(bot, -0.55);
    let tries = 0;
    for (const spot of bedSpots(bot, here)) {
        if (await skills.goToPosition(bot, spot.foot.x, spot.foot.y, spot.foot.z, 2)) return spot;
        assertActionOwner(bot);
        if (bot.interrupt_code || ++tries >= TRIES) break;
    }
    say(`There is no room within ${AROUND} blocks for the bed you carry: it takes two free cells in a row, on flat, dry ground.`);
    return null;
}

/** The last thing that was said of what the bot is at, or null. */
export const lastWord = bot => String(bot.output ?? '').trim().split('\n').pop() || null;

/**
 * @typedef {object} Night - how it went in a bed
 * @property {boolean} slept - until morning
 * @property {string|null} [why] - what kept it from that, in a sentence
 * @property {boolean} [over] - whether that goes for any bed, as with monsters nearby, and not for this one alone
 */
const OF_THIS_BED = /occupied|obstructed|too ?far/i; // what a server says of one bed

/** Sleeps in the bed at these cells. @returns {Promise<Night>} */
export async function lieIn(bot, cells, say) {
    try {
        const slept = await skills.goToBed(bot, cells);
        return { slept, why: slept ? null : lastWord(bot) };
    } catch (error) {
        assertActionOwner(bot);
        return { slept: false, why: say(`You could not sleep: ${error.message}.`), over: !OF_THIS_BED.test(error.message) };
    }
}

/**
 * Sleeps in the bed the bot carries.
 * @param {object} bot
 * @param {{foot: Vec3, head: Vec3, facing: string}} spot - where it goes
 * @param {object} options
 * @param {(cell: object) => void} options.mark - says that what goes in a cell is the bot's to take down again
 * @param {(text: string) => string} options.say
 * @param {(bed: object|null) => void} options.left - told where the bed stands while it is out of the bag
 * @returns {Promise<Night>}
 */
export async function sleepInCarried(bot, { foot, head, facing }, { mark, say, left }) {
    mark(foot); mark(head);
    const placed = await skills.placeBlock(bot, carriedBed(bot).name, foot.x, foot.y, foot.z, 'bottom', true, { facing });
    assertActionOwner(bot);
    const set = known(bot, foot);
    if (!placed && !isBed(set)) return { slept: false, why: lastWord(bot) };
    left(foot);
    const night = await lieIn(bot, isBed(set) ? halvesOf(set) : [foot, head], say);
    await pickUp(bot, foot, { say, left });
    return night;
}

/**
 * Takes the bed the bot has just slept in along, so that it has one wherever the next night finds it. Not with a bed in
 * the bag already: then this one may be where it lives. And not somebody else's: under good-neighbor rules only a bed the
 * bot put there itself, and for itself.
 * @param {object} bot
 * @param {object|null} bed - the block it slept in
 * @param {object} options - as for `sleepInCarried`, and `protector`: whose blocks are whose (neighbor/points.js), or null
 */
export async function takeAlong(bot, bed, { say, left, protector }) {
    if (!bed || carriedBed(bot) || !isBed(known(bot, bed.position))) return;
    const halves = halvesOf(bed);
    const cell = protector ? halves.find(half => { const { own, owner } = protector.whose(half); return own && !owner; }) : halves[0];
    if (!cell) return;
    if (bot.inventory.emptySlotCount?.() === 0) { say('Your bag is full, so your bed stays where it is.'); return; }
    // It built the bed to stay, and leaves such a block alone like anyone's: this one it takes down after all.
    const over = protector?.permit(({ x, y, z, owner }) => (!owner && x === cell.x && y === cell.y && z === cell.z ? { ok: true } : null));
    try { await pickUp(bot, cell, { say, left }); }
    catch (error) {
        assertActionOwner(bot);
        say(`${isBed(known(bot, cell)) ? 'Your bed stays where it is' : 'You took your bed down, but did not get it into your bag'}: ${error.message}`);
    }
    finally { over?.(); }
}

/** Takes a bed the bot put down back into its bag, and no other that lies about: whoever slept beside it takes theirs down at the same moment. */
export async function pickUp(bot, bed, { say, left }) {
    assertActionOwner(bot);
    const had = bedsCarried(bot), isGone = () => { const block = known(bot, bed); return Boolean(block) && !isBed(block); };
    if (!isGone() && bot.entity.position.distanceTo(bed) > 3) await skills.goToPosition(bot, bed.x, bed.y, bed.z, 2);
    const block = known(bot, bed);
    if (isBed(block)) {
        const halves = halvesOf(block).map(({ x, z }) => ({ x: x + 0.5, z: z + 0.5 })), its = new Set();
        // What lay by the bed once is the bed, wherever water takes it.
        const isIt = ({ id, position }) => { if (halves.some(half => flat(half, position) <= BY_THE_BED)) its.add(id); return its.has(id); };
        await lookInto(bot, bed, { x: 0.5, y: 0.3, z: 0.5 });
        await digOut(bot, bed);
        await wait(300);
        await skills.pickupNearbyItems(bot, false, { only: item => bedsCarried(bot) === had && isIt(item) });
    }
    left(null);
    if (isBed(block) && bedsCarried(bot) === had && !isBed(known(bot, bed))) say('You took your bed down, but did not get it into your bag.');
    else if (carriedBed(bot)) say('You picked your bed up again. When you die you do not come back here: a bed holds your respawn point only while it stands.');
}
