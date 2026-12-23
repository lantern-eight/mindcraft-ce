// SPDX-License-Identifier: CC0-1.0
// How gathering asks for a look for a drop that didn't come (the DROP_LOOK slot, points.js).
import { ask } from '../framework/index.js';
import { DROP_LOOK } from './points.js';

/**
 * After a block's drop didn't reach the bag: looks for it, when a module has a way to.
 * @param {object} bot
 * @param {{x:number,y:number,z:number}} cell - where the block was
 * @param {object} [how]
 * @param {boolean} [how.scattered] - the drops are pieces that fell from higher up, and may lie to any side
 * @returns {Promise<boolean>} true when the bot looked, so the caller should pick up again
 */
export async function lookForDrop(bot, cell, how = {}) {
    const look = ask(bot, DROP_LOOK);
    if (!look || !cell) return false;
    return Boolean(await look(bot, cell, how));
}
