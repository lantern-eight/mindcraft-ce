// SPDX-License-Identifier: CC0-1.0
// How far a bot that is shut in may drop to get on.
//
// A walk drops three blocks at most, the deepest fall that costs no health. On top of a felled trunk, or on a ledge
// four blocks up, that leaves a bot with no way at all, where a player hops down and loses half a heart. So a walk that finds no
// way may fall further, twice over: first as far as costs little, and after digging found no way either, as far as the bot's
// health stands. It never falls further than leaves it a few hearts: a bot badly hurt waits, or digs.

const FREE_FALL = 3;        // blocks a fall costs nothing for; each one more takes a point of health (half a heart)
const LITTLE = 3;           // points of health the first such drop may cost
const MOST = 12;            // points the second may
const KEEP = 7;             // points the bot has left after either, at least

/**
 * The falls a shut-in bot may take, in blocks, as its health is now; a drop it can't afford is left out.
 * @param {{health?: number}} bot
 * @returns {{drop?: number, dropFar?: number}}
 */
export function fallsFor(bot) {
    const spare = Math.floor((bot.health ?? 0) - KEEP), falls = {};
    if (spare >= 1) falls.drop = FREE_FALL + Math.min(LITTLE, spare);
    if (spare > LITTLE) falls.dropFar = FREE_FALL + Math.min(MOST, spare);
    return falls;
}

/**
 * Lets the pathfinder's routes drop this many blocks, as its movements are now.
 * @returns {() => void} puts back what it was
 */
export function allowFall(bot, blocks) {
    const movements = bot.pathfinder?.movements;
    if (!movements) return () => {};
    const before = movements.maxDropDown;
    // The pathfinder counts down to the block landed on, one more than the fall.
    movements.maxDropDown = Math.max(before ?? 0, blocks + 1);
    return () => { movements.maxDropDown = before; };
}
