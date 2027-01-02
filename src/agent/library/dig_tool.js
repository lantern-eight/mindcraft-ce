// SPDX-License-Identifier: CC0-1.0
// Whether the bag has a pickaxe to spare for the rock a job is about to dig, asked before each step of it (the DIG_TOOL
// slot, points.js). With no module answering the job digs on with what the bag holds, as in Mindcraft.
import { ask } from '../framework/index.js';
import { DIG_TOOL } from './points.js';

const GO_ON = Object.freeze({ stop: null, made: false });

/**
 * Before digging: whether to stop (and why), and whether a new pickaxe was made, for which the bot may have moved.
 * @param {object} bot
 * @param {(object|null)[]} blocks - what is about to be dug, as far as the bot knows it
 * @param {{wanted?: boolean}} [what] - `wanted`: the job is after those blocks themselves, not a way through them
 * @returns {Promise<{stop: string|null, made: boolean}>}
 */
export async function readyToDig(bot, blocks, { wanted = false } = {}) {
    return await ask(bot, DIG_TOOL)?.(blocks.filter(Boolean), { wanted }) ?? GO_ON;
}
