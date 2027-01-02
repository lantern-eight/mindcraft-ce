// SPDX-License-Identifier: CC0-1.0
// Where goToBed asks which of the free beds it found the bot should try first. The answer is the BED_CHOICE slot
// (points.js), given by nights. With none it is the nearest, as in stock Mindcraft.
import { ask } from '../framework/index.js';
import { BED_CHOICE } from './points.js';

const KNOWN = 64; // the beds an answer picks from: a village has a few dozen
const TRIES = 3;  // the beds a bot walks to before it gives up

/**
 * @param {object} bot
 * @param {(count: number) => object[]} find - the nearest free beds, by their head, as many as asked for
 * @param {{x: number, y: number, z: number}[]|null} [only] - the cells of a bed that is chosen already
 * @returns {object[]} the beds to try, the first one first
 */
export function bedsToTry(bot, find, only = null) {
    if (only) return find(KNOWN).filter(({ position: { x, y, z } }) => only.some(cell => cell.x === x && cell.y === y && cell.z === z));
    const inOrder = ask(bot, BED_CHOICE);
    return inOrder ? inOrder(find(KNOWN)).slice(0, TRIES) : find(1);
}
