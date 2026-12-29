// SPDX-License-Identifier: CC0-1.0
// Sleeping in a bed the bot carries: put down beside it, slept in, and picked up again.
import { assertActionOwner } from '../action_context.js';
import { holdHand } from '../hand.js';
import * as skills from '../library/skills.js';
import * as world from '../library/world.js';
import { centre, digOut, kindAt, known, lookInto } from './hands.js';
import { DIRECTIONS } from './plan.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const isBedName = name => name === 'bed' || Boolean(name?.endsWith('_bed'));
export const isBed = block => isBedName(block?.name);
/** The bed in the bag, or null. */
export const carriedBed = bot => bot.inventory.items().find(item => isBedName(item.name)) ?? null;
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
/** The beds the bot knows of, nearest first. Both halves of a bed are among them. */
export const bedsNear = (bot, within, count = 64) => world.getNearestBlocksWhere(bot, isBed, within, count);
/** The nearest of them, or null. */
export const bedNear = (bot, within) => bedsNear(bot, within, 1)[0] ?? null;

/** Where the bed can go: its foot beside the bot and its head beyond, both on whole ground, as `{ foot, head, d }`. */
export function bedSpot(kind, here) {
    for (const d of DIRECTIONS) {
        const foot = { x: here.x + d.x, y: here.y, z: here.z + d.z }, head = { x: foot.x + d.x, y: here.y, z: foot.z + d.z };
        const fits = cell => kind(cell) === 'open' && kind({ ...cell, y: cell.y + 1 }) === 'open' && kind({ ...cell, y: cell.y - 1 }) === 'solid';
        if (fits(foot) && fits(head)) return { foot, head, d };
    }
    return null;
}

/**
 * Sleeps in the bed the bot carries.
 * @param {object} bot
 * @param {{x: number, y: number, z: number}} here - the cell the bot stands in
 * @param {object} options
 * @param {(cell: object) => void} options.mark - says that what goes in a cell is the bot's to take down again
 * @param {(text: string) => void} options.say
 * @param {(bed: object|null) => void} options.left - told where the bed stands while it is out of the bag
 * @returns {Promise<boolean>} whether it slept until morning
 */
export async function sleepInCarried(bot, here, { mark, say, left }) {
    for (const d of DIRECTIONS) await lookInto(bot, { x: here.x + d.x, y: here.y - 1, z: here.z + d.z }, { x: 0.5, y: 1, z: 0.5 });
    const spot = bedSpot(cell => kindAt(bot, cell), here);
    if (!spot) { say('There is no room here for the bed you carry: it takes two free cells in a row, on flat ground.'); return false; }
    await centre(bot, here);
    const release = holdHand(bot, 'place');
    try {
        await bot.equip(carriedBed(bot), 'hand');
        const under = { ...spot.foot, y: spot.foot.y - 1 };
        // The bed's head goes the way the bot faces.
        await lookInto(bot, under, { x: 0.5, y: 1, z: 0.5 });
        assertActionOwner(bot);
        mark(spot.foot); mark(spot.head);
        await bot.placeBlock(known(bot, under), { x: 0, y: 1, z: 0 });
    } catch (error) {
        assertActionOwner(bot);
        if (!isBed(known(bot, spot.foot))) { say(`The bed would not go down: ${error.message}.`); return false; }
    } finally { release(); }
    left(spot.foot);
    await wait(300);
    let slept = false;
    try { slept = await skills.goToBed(bot); }
    catch (error) { assertActionOwner(bot); say(`You could not sleep: ${error.message}.`); }
    await pickUp(bot, spot.foot, { say, left });
    return slept;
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

/** Takes a bed the bot put down back into its bag. */
export async function pickUp(bot, bed, { say, left }) {
    assertActionOwner(bot);
    const block = known(bot, bed);
    if (isBed(block)) {
        if (bot.entity.position.distanceTo(block.position) > 3) await skills.goToPosition(bot, bed.x, bed.y, bed.z, 2);
        await lookInto(bot, bed, { x: 0.5, y: 0.3, z: 0.5 });
        await digOut(bot, bed);
        await wait(300);
        await skills.pickupNearbyItems(bot);
    }
    left(null);
    if (carriedBed(bot)) say('You picked your bed up again. When you die you do not come back here: a bed holds your respawn point only while it stands.');
}
