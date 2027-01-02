// SPDX-License-Identifier: CC0-1.0
// The small moves a shelter takes: standing in the middle of a cell or at its edge, digging one block, setting one down
// right beside the bot. Mindcraft's own placeBlock steps back from a block that close, and a shelter's walls are all
// that close.
import Vec3 from 'vec3';
import { assertActionOwner } from '../action_context.js';
import { ask } from '../framework/index.js';
import { KEY_WALK } from '../body/points.js';
import { holdHand } from '../hand.js';
import { landed, sideToPlaceAgainst } from '../library/look_first.js';
import { timedDig } from '../library/mining.js';
import { worldQueries } from '../library/world_queries.js';
import { closers, kindOf } from './cells.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const vec = cell => new Vec3(cell.x, cell.y, cell.z);
const SIDES = [new Vec3(0, -1, 0), new Vec3(1, 0, 0), new Vec3(-1, 0, 0), new Vec3(0, 0, 1), new Vec3(0, 0, -1), new Vec3(0, 1, 0)];
const JUMP_ABOVE = 0.95; // how high the feet have to be in a jump to set a block down on one a head's height up

/** The block at a cell as the bot knows it, open space it has seen included. */
export const known = (bot, cell) => worldQueries(bot).believedAt(bot, vec(cell));
export const kindAt = (bot, cell) => kindOf(known(bot, cell));

/**
 * Walks to a point close by on the keys, whichever way the bot faces: to the middle of its cell, or up to an edge, which
 * it does sneaking so as not to go over it. `over` is for a step down into a hole, where sneaking would hold it back.
 * @returns {Promise<boolean>} whether it got there
 */
export async function stepTo(bot, x, z, { within = 0.12, sneak = false, over = false, maxMs = 1500, done = () => false } = {}) {
    const walkToward = ask(bot, KEY_WALK), started = Date.now();
    const off = () => Math.hypot(x - bot.entity.position.x, z - bot.entity.position.z);
    try {
        while (!done() && off() > within && Date.now() - started < maxMs) {
            assertActionOwner(bot);
            const yaw = Math.atan2(-(x - bot.entity.position.x), -(z - bot.entity.position.z));
            if (walkToward) walkToward(yaw); else await bot.look(yaw, bot.entity.pitch, true);
            // Slowly at the end, so as not to run past.
            bot.setControlState('sneak', sneak || (!over && off() < 0.6));
            bot.setControlState('forward', true);
            await wait(50);
        }
        return done() || off() <= within * 1.5;
    } finally {
        walkToward?.(null);
        for (const key of ['forward', 'back', 'left', 'right', 'sneak']) bot.setControlState(key, false);
    }
}

/** Stands the bot in the middle of a cell it is in, so that its body is clear of the cells beside. */
export const centre = (bot, cell) => stepTo(bot, cell.x + 0.5, cell.z + 0.5);

/** Turns the bot to a point of a cell, and gives what it sees there a moment to be taken in. */
export async function lookInto(bot, cell, { x = 0.5, y = 0.5, z = 0.5 } = {}) {
    await bot.lookAt(vec(cell).offset(x, y, z), true);
    await wait(60);
}

/** A look all round, down at the ground about the bot or up at what is over it. */
export async function lookAbout(bot, pitch) {
    const yaw = bot.entity.yaw;
    for (let quarter = 1; quarter <= 4; quarter++) {
        assertActionOwner(bot);
        await bot.look(yaw + quarter * Math.PI / 2, pitch, true);
        await wait(60);
    }
}

/** Digs the block in a cell with the best tool for it. Rejects when the dig is refused or cut short. */
export async function digOut(bot, cell) {
    const block = known(bot, cell);
    if (!block || kindOf(block) === 'open') return;
    await bot.tool?.equipForBlock?.(block);
    assertActionOwner(bot);
    await timedDig(bot, block, true);
    assertActionOwner(bot);
}

/**
 * Sets a block from the bag down in an open cell beside the bot.
 * @param {object} bot
 * @param {{x: number, y: number, z: number}} cell
 * @param {object} [options]
 * @param {(cell: object) => void} [options.mark] - told of the cell just before
 * @param {boolean} [options.jump] - set down from the top of a jump, on a block whose top is over the bot's eyes
 * @returns {Promise<boolean>} whether the cell is closed
 */
export async function setDown(bot, cell, { mark = () => {}, jump = false } = {}) {
    const target = vec(cell);
    const closed = () => ['solid', 'falling'].includes(kindAt(bot, cell));
    for (let tries = 0; tries < 3 && !closed(); tries++) {
        assertActionOwner(bot);
        // What falls can stand on something, and holds up no roof.
        const item = closers(bot)[0];
        if (!item) return false;
        await lookInto(bot, cell);
        const release = holdHand(bot, 'place');
        try {
            await bot.equip(item, 'hand');
            const empty = block => !['solid', 'falling'].includes(kindOf(block));
            const side = sideToPlaceAgainst(bot, target, jump ? [SIDES[0]] : SIDES, empty);
            if (!side) { await wait(200); continue; }
            const at = side.buildOffBlock.position.offset(0.5 + side.faceVec.x / 2, 0.5 + side.faceVec.y / 2, 0.5 + side.faceVec.z / 2);
            await bot.lookAt(at, true);
            assertActionOwner(bot);
            mark(cell);
            if (jump) {
                const floor = bot.entity.position.y, started = Date.now();
                bot.setControlState('jump', true);
                while (bot.entity.position.y < floor + JUMP_ABOVE && Date.now() - started < 1000) await wait(10);
                bot.setControlState('jump', false);
            }
            await bot.placeBlock(side.buildOffBlock, side.faceVec);
        } catch (error) {
            assertActionOwner(bot);
            console.log(`[nights] A block would not go in at ${cell.x}, ${cell.y}, ${cell.z}: ${error.message}`);
        } finally {
            if (jump) { bot.setControlState('jump', false); await landed(bot); }
            release();
        }
        await wait(150);
    }
    return closed();
}
