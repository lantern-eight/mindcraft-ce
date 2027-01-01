// SPDX-License-Identifier: CC0-1.0
// What a skill that searches asks of the modules: whether to look around first (the SEARCH_LOOK slot, points.js), where a
// mob it didn't find was last seen or heard (LAST_KNOWN), and what is remembered of what it didn't find (LAST_SEEN). And what
// one that waits asks of them: to look about meanwhile (WAITING_LOOK).
import { ask } from '../framework/index.js';
import { LAST_KNOWN, LAST_SEEN, PLAYER_SEEK, SEARCH_LOOK, WAITING_LOOK } from './points.js';
import { isAsked, mobAsked, woolAmong, woolCounts } from './sheep.js';
import { whereFrom } from './where.js';
import { getNearbyEntities, getPlayerEntity, getPlayerEntry } from './world.js';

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
 * For every loop that waits for something, once a round, whatever the round's length up to two seconds: looks about now and
 * then, when a module's way says to. It takes no time, and a wait that has only begun isn't disturbed.
 * @param {object} bot
 */
export function lookWhileWaiting(bot) {
    ask(bot, WAITING_LOOK)?.(bot);
}

/**
 * Where the bot remembers what a search came up without, for its answer (the LAST_SEEN slot): "You remember one at 31, 95,
 * 10: 120 blocks north, seen 2 hours ago." At most three places, at any distance, each told once however many are there.
 * @param {object} bot
 * @param {object} what - one of these, by the game's own names:
 * @param {string} [what.mob] - an animal or a villager, or sheep of one color ("white sheep"). The one most worth the walk
 *   comes first, by how far off it was and how long ago, and one right here is left out: the bot has just looked
 * @param {string|string[]} [what.block] - blocks. An ore's deepslate form goes with it
 * @param {string} [what.thing] - any block of a kind world memory keeps (memory/kinds.js): 'bed', 'container', 'workstation'.
 *   Or 'field': crops of any kind, ripe or not
 * @param {string|string[]} [what.item] - items, in the chests and furnaces the bot looked into and may take from
 * @param {string|string[]} [what.crop] - crops, by their plants' names: how many were ripe in the fields the bot may pick
 * @param {string} [what.place] - a place's name the bot doesn't know: the nearest places it does know, and what is at each
 * @param {object} [options]
 * @param {number} [options.range] - how far the search looked, in blocks. A block, a thing or a field nearer than that is left
 *   out: the search knows of it, and passed it over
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
 * For a bot that carries no tool it can mine any of these blocks with: where it remembers one, as `youRemember` says it.
 * @param {object} bot
 * @param {...object} blocks
 * @returns {string} the sentence, with a space before it, or nothing
 */
export function toolRemembered(bot, ...blocks) {
    const tools = new Set(blocks.flatMap(block => Object.keys(block?.harvestTools ?? {})));
    return youRemember(bot, { item: [...tools].map(id => bot.registry.items[id]?.name).filter(Boolean) });
}

const IN_VIEW = 64; // blocks: as far as a mob is told one from another
const ONE_FLOCK = 16; // blocks: a mob seen this near a remembered place is one of those remembered there

/** Where a mob was last seen or heard, as the LAST_KNOWN slot answers, in words. A sound says nothing of a color. */
function lastWords(bot, mob, last) {
    const seconds = Math.max(1, Math.round(last.msAgo / 1000));
    const ago = `${seconds} second${seconds === 1 ? '' : 's'} ago`;
    if (last.heard) return `The last ${mobAsked(mob).kind} heard was ${ago}: ${last.text}.`;
    return `The last ${mob} seen was ${ago} at ${[last.x, last.y, last.z].map(Math.floor).join(', ')}: ${whereFrom(bot.entity.position, last)}.`;
}

/**
 * For a search for a mob that found none: turns to where one was last seen or heard and searches once more. When that finds
 * none either, it says what is known of them.
 * @param {object} bot
 * @param {{mob: string}} what - the mob, as `youRemember` takes it
 * @param {() => (object|null|undefined)} find - the search
 * @param {(entity: object) => boolean} [fits] - which mobs the search takes, when that is more than what was asked for
 * @returns {Promise<{mob: object|null, known: string}>} the mob it found; or none, and words to go after the search's own,
 *   with a space before them
 */
export async function lookWhereLast(bot, what, find, fits = null) {
    const asked = mobAsked(what.mob);
    const last = await ask(bot, LAST_KNOWN)?.(bot, asked.kind, { fits: fits ?? (entity => isAsked(bot, asked, entity)), found: () => Boolean(find()) });
    const mob = (last && find()) || null;
    if (mob) return { mob, known: '' };
    const others = asked.wool && woolAmong(bot, getNearbyEntities(bot, IN_VIEW).filter(entity => !isAsked(bot, asked, entity)));
    // The one last seen is often of a flock that memory names, with how many they are: then that says it all.
    let isNamed = false;
    const note = spot => { isNamed ||= Math.hypot(spot.x - last.x, spot.y - last.y, spot.z - last.z) <= ONE_FLOCK; return null; };
    const remembered = youRemember(bot, what, last && !last.heard ? { note } : {});
    return { mob: null, known: [
        others ? ` Other sheep in view: ${woolCounts(others)}.` : '',
        last && !isNamed ? ` ${lastWords(bot, what.mob, last)}` : '',
        remembered,
    ].join('') };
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
