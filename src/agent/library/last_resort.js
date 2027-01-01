// SPDX-License-Identifier: CC0-1.0
// How a walk asks what is left to try when it isn't getting anywhere (the LAST_RESORTS slot, points.js).
//
// goToGoal plans a walk and hands it to the pathfinder. A block the bot's tools can't harvest is never dug on
// the way, since digging it wastes it. With no module answering that is all there is: a walk the pathfinder
// can't make fails, exactly as Mindcraft has it.
import { ask } from '../framework/index.js';
import { LAST_RESORTS } from './points.js';

/** The pathfinder leaves out a block whose price to break reaches this. */
export const NEVER_DUG = 100;

/**
 * What digging this block adds to a route's price, for a block the bot's best tool can't harvest. NEVER_DUG, the
 * answer with no module's, keeps the block out of every route and stops a walk that digs it.
 * @returns {number}
 */
export function wastedDigPrice(bot, block) {
    return ask(bot, LAST_RESORTS)?.digPrice?.(bot, block) ?? NEVER_DUG;
}

/**
 * Whether the walk to this goal will dig this block by hand from its start, though the searches made before it (goToGoal)
 * leave it out: then no tool for it is nothing to tell.
 * @returns {boolean}
 */
export function digsByHand(bot, goal, block) {
    return ask(bot, LAST_RESORTS)?.digsByHand?.(bot, goal, block) ?? false;
}

/**
 * Makes a planned walk. `go` hands the goal to the pathfinder and resolves when the bot is there, or rejects
 * with the pathfinder's reason. With no module's way the walk is `go`, once. A module's way of walking may
 * call it again after trying something else, and rejects when it has nothing left to try.
 * @param {object} bot
 * @param {object} goal - the pathfinder goal of the walk
 * @param {(bot: object, text: string) => void} log
 * @param {() => Promise<void>} go
 * @returns {Promise<void>}
 */
export function walkWith(bot, goal, log, go) {
    const resorts = ask(bot, LAST_RESORTS);
    return resorts?.walk ? resorts.walk(bot, goal, log, go) : go();
}

/**
 * Whether a module's way of walking deals with a walk that keeps getting stuck: it then decides when to try
 * something else and when to give up, and goToGoal's own count of stuck resets stands aside.
 * @param {object} bot
 * @returns {boolean}
 */
export function walkHandlesStuck(bot) {
    return Boolean(ask(bot, LAST_RESORTS)?.walk);
}
