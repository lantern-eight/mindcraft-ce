// SPDX-License-Identifier: CC0-1.0
// Where a walk asks what is left to try when it isn't getting anywhere.
//
// goToGoal plans a walk and hands it to the pathfinder. A block the bot's tools can't harvest is never dug on
// the way, since digging it wastes it. With nothing installed here that is all there is: a walk the pathfinder
// can't make fails, exactly as Mindcraft has it. Another module can install last resorts: a way of making the
// walk that tries more when the pathfinder fails, and a price at which a block the tools can't harvest is dug
// after all.
//
// The setter lives here rather than in skills.js on purpose: skills.js is handed to generated code, so a
// setter there would let that code swap the resorts.

/** The pathfinder leaves out a block whose price to break reaches this. */
export const NEVER_DUG = 100;

let resorts = null;

/**
 * Installs the last resorts, or removes them with null. Each part is optional.
 * @param {{
 *   walk?: (bot: object, goal: object, log: (bot: object, text: string) => void, go: () => Promise<void>) => Promise<void>,
 *   digPrice?: (bot: object, block: object) => number,
 * }|null} installed
 */
export function setLastResorts(installed) {
    resorts = installed ?? null;
}

/**
 * What digging this block adds to a route's price, for a block the bot's best tool can't harvest. NEVER_DUG, the
 * answer with nothing installed, keeps the block out of every route and stops a walk that digs it.
 * @returns {number}
 */
export function wastedDigPrice(bot, block) {
    return resorts?.digPrice?.(bot, block) ?? NEVER_DUG;
}

/**
 * Makes a planned walk. `go` hands the goal to the pathfinder and resolves when the bot is there, or rejects
 * with the pathfinder's reason. With nothing installed the walk is `go`, once. An installed way of walking may
 * call it again after trying something else, and rejects when it has nothing left to try.
 * @param {object} bot
 * @param {object} goal - the pathfinder goal of the walk
 * @param {(bot: object, text: string) => void} log
 * @param {() => Promise<void>} go
 * @returns {Promise<void>}
 */
export function walkWith(bot, goal, log, go) {
    return resorts?.walk ? resorts.walk(bot, goal, log, go) : go();
}

/**
 * Whether an installed way of walking deals with a walk that keeps getting stuck: it then decides when to try
 * something else and when to give up, and goToGoal's own count of stuck resets stands aside.
 * @returns {boolean}
 */
export function walkHandlesStuck() {
    return Boolean(resorts?.walk);
}
