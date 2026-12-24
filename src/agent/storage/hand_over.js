// SPDX-License-Identifier: CC0-1.0
// Handing an item to a player: find them, throw it to them, and see them take it. For !bringItem.
//
// The walk up, the throw and the wait are `giveToPlayer`'s (library/skills.js), as for `!givePlayer`: it throws
// from where a throw lands within the player's reach, and out of the bot's own, on either edition.
//
// Finding the player goes through `world.getPlayerEntity`, which fair play limits to a player the bot knows
// is there. A bot that has just fetched the thing from a chest faces the chest, with its back to whoever asked,
// so a player out of view is looked round for first (fair play's look round, a look at a time, stopping once they
// are seen), as a player turns back.
import { assertActionOwner } from '../action_context.js';
import * as world from '../library/world.js';
import { giveToPlayer } from '../library/skills.js';
import { lookAround } from '../perception/look_around.js';

/** Turns the bot every way afresh, a look at a time, until `found` says to stop. Nothing to do seeing all around. */
const lookRoundFor = (bot, found) => lookAround(bot, { since: Date.now(), stop: found });

const countOf = (bot, name) => (bot.inventory?.items?.() ?? []).filter(item => item.name === name).reduce((n, item) => n + item.count, 0);

/**
 * Throws `count` of an item to a player and waits for them to take it.
 * @param {object} bot
 * @param {string} name - the item
 * @param {string} player - who gets it
 * @param {number} count
 * @param {object} [options] - and giveToPlayer's own: how long the player has to take it
 * @param {(bot: object, found: () => boolean) => Promise<*>} [options.lookFor] - looks round until `found`; stands
 *     in for fair play's look round in tests
 * @returns {Promise<{thrown: number, taken: boolean, problem?: string}>} `problem`: why not all of it was thrown
 */
export async function handOver(bot, name, player, count, { lookFor = lookRoundFor, ...giving } = {}) {
    const known = () => Boolean(world.getPlayerEntity(bot, player));
    if (!known()) await lookFor(bot, () => Boolean(bot.interrupt_code) || known());
    if (!known()) return { thrown: 0, taken: false, problem: `you don't know where ${player} is: they need to be near and in view` };
    const before = countOf(bot, name);
    let taken = false, problem = null;
    // A throw the server refuses is an error, as a walk with no way is; what left the inventory by then is what counts.
    try { taken = await giveToPlayer(bot, name, player, count, giving); }
    catch (error) { assertActionOwner(bot); problem = error.message; }
    const thrown = Math.max(0, before - countOf(bot, name));
    if (problem) return { thrown, taken: false, problem };
    if (thrown) return { thrown, taken };
    return { thrown, taken: false, problem: known() ? 'you found no place to throw it to them from' : `${player} went out of sight` };
}
