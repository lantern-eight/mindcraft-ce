// SPDX-License-Identifier: CC0-1.0
// What a skill that searches asks of the modules: whether to look around first (the SEARCH_LOOK slot, points.js), and
// what is remembered of what it didn't find (LAST_SEEN).
import { ask } from '../framework/index.js';
import { LAST_SEEN, PLAYER_SEEK, SEARCH_LOOK } from './points.js';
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
 * Where the bot remembers what a search came up without, for its answer (the LAST_SEEN slot): "You remember one at 31, 95,
 * 10: 120 blocks north, seen 2 hours ago." At most three places, at any distance, each told once however many are there.
 * @param {object} bot
 * @param {object} what - one of these, by the game's own names:
 * @param {string} [what.mob] - an animal or a villager. The one most worth the walk comes first, by how far off it was and how
 *   long ago, and one right here is left out: the bot has just looked
 * @param {string|string[]} [what.block] - blocks. An ore's deepslate form goes with it
 * @param {string} [what.thing] - any block of a kind world memory keeps (memory/kinds.js): 'bed', 'container', 'workstation'
 * @param {string|string[]} [what.item] - items, in the chests and furnaces the bot looked into and may take from
 * @param {object} [options]
 * @param {number} [options.range] - how far the search looked, in blocks. A block or a thing nearer than that is left out:
 *   the search knows of it, and passed it over
 * @param {number} [options.limit] - how many places at most
 * @param {(spot: {name, x, y, z, distance}) => boolean} [options.first] - the places to name before the rest: the bot's own beds
 * @param {(spot: object) => string|null} [options.note] - a few words to say with a place ("a villager's")
 * @returns {string} the sentence, with a space before it, to go after the search's own; or nothing
 */
export function youRemember(bot, what, options = {}) {
    const known = ask(bot, LAST_SEEN)?.(what, options);
    return known ? ` ${known}` : '';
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
