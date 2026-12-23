// SPDX-License-Identifier: CC0-1.0
// How a skill that searches asks whether to look around first (the SEARCH_LOOK slot, points.js).
import { ask } from '../framework/index.js';
import { SEARCH_LOOK } from './points.js';

/**
 * Before a skill acts on what its search found: looks around first when a module's way says to.
 * @param {object} bot
 * @param {{x:number,y:number,z:number}|null|undefined} nearest - where the nearest find is, if any
 * @returns {Promise<boolean>} true when the bot looked around, so the skill should search again
 */
export async function lookBeforeSearch(bot, nearest) {
    const look = ask(bot, SEARCH_LOOK);
    if (!look) return false;
    return Boolean(await look(bot, nearest ?? null));
}
