// SPDX-License-Identifier: CC0-1.0
// How a skill that searches asks whether to look around first (the SEARCH_LOOK slot, points.js).
import { ask } from '../framework/index.js';
import { PLAYER_SEEK, SEARCH_LOOK } from './points.js';
import { getPlayerEntity, getPlayerEntry } from './world.js';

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

/**
 * A player by name, for a skill about to go to them or hand them something: one who is on the server and out of view may
 * stand behind the bot, so it looks around before it gives up on them. When that shows nobody, a module's way of going to
 * them is asked (`PLAYER_SEEK`), which can be a long walk.
 * @param {object} bot
 * @param {string} username
 * @param {object} [options]
 * @param {() => boolean} [options.walk] - whether to go there, asked once a look has shown nobody: a skill may have nothing
 *   to go there for
 * @returns {Promise<object|null>} the player's entity, or null when the bot can't see them
 */
export async function findPlayer(bot, username, { walk = () => true } = {}) {
    const inView = getPlayerEntity(bot, username);
    if (inView || !getPlayerEntry(bot, username)) return inView;
    const found = await lookBeforeSearch(bot, null) ? getPlayerEntity(bot, username) : null;
    if (found || !walk() || bot.interrupt_code) return found;
    return await ask(bot, PLAYER_SEEK)?.(username) ?? null;
}
