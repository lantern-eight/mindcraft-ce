// SPDX-License-Identifier: CC0-1.0
// How the trip in flight may get where it is going: on foot alone, or digging its way, or building it, or any.
//
// A player sent across a village keeps to the streets and digs through nobody's wall; one sent to a spot
// across a ravine bridges it; one sent through a hill tunnels. The model says which when it sends the bot
// (src/agent/trips/), and every walk the trip makes plans by it: goToGoal shapes its movements here, the legs
// of a long walk are themselves goToGoal walks, and stuck recovery asks before it digs by hand.
//
// The way lives here rather than in skills.js on purpose: skills.js is handed to generated code, so a setter
// there would let that code change what a trip was told it may do.

/** What each way lets a trip do. */
export const WAYS = Object.freeze({
    any: Object.freeze({ dig: true, build: true }),
    walk: Object.freeze({ dig: false, build: false }),
    dig: Object.freeze({ dig: true, build: false }),
    build: Object.freeze({ dig: false, build: true }),
});

const ways = new WeakMap(); // bot -> a key of WAYS, for the trip in flight
const careful = new WeakSet(); // bots whose trip in flight goes at a walk, with no jumps over gaps

/**
 * Sets how the bot's trip in flight may get there, or puts back the default (any) with null. A careful trip
 * also goes at a walk and jumps no gap, as a player testing a route step by step does (walkToCoordinates);
 * the model has no word for it.
 * @param {object} bot
 * @param {string|null} way - a key of WAYS
 * @param {object} [options]
 * @param {boolean} [options.careful]
 */
export function setTripWay(bot, way, { careful: isCareful = false } = {}) {
    if (way && way !== 'any' && WAYS[way]) ways.set(bot, way);
    else ways.delete(bot);
    if (isCareful) careful.add(bot);
    else careful.delete(bot);
}

/** Whether the bot's trip in flight goes carefully (setTripWay). */
export const tripIsCareful = bot => careful.has(bot);

/** How the bot's trip in flight may get there: a key of WAYS, `any` when nothing was said. */
export const tripWayOf = bot => ways.get(bot) ?? 'any';
/** Whether the trip in flight may dig its way. */
export const mayDig = bot => WAYS[tripWayOf(bot)].dig;
/** Whether the trip in flight may place blocks to get on: bridges, towers, steps. */
export const mayBuild = bot => WAYS[tripWayOf(bot)].build;

const limits = new WeakMap(); // bot -> what its walks may put down and dig
/**
 * Limits what the bot's walks put down and dig, whichever way they may go. Null takes the limits away.
 * @param {object} bot
 * @param {{climbOn?: (id: number) => boolean, digPrice?: (block: object) => number, putPrice?: (block: object) => number}|null} what
 *   climbOn: whether an item will do to climb on; digPrice, putPrice: what a walk pays on top to dig a block, or to put one where
 *   this one is, in blocks walked, and 100 for never
 */
export function limitWalks(bot, what) {
    if (what) limits.set(bot, what);
    else limits.delete(bot);
}

/** Whether the bot's walks may climb on an item now, by id. */
export const mayClimbOn = (bot, id) => limits.get(bot)?.climbOn?.(id) ?? true;

/**
 * Shapes the pathfinder movements a walk is about to plan with to the way of the trip in flight. A trip that
 * may do anything is left as it is.
 * @param {object} bot
 * @param {...object} movements
 */
export function shapeForTrip(bot, ...movements) {
    const way = WAYS[tripWayOf(bot)];
    for (const moves of movements) {
        if (!way.dig) moves.canDig = false;
        if (!way.build) {
            moves.scafoldingBlocks = [];
            moves.allow1by1towers = false;
        }
        if (limits.has(bot)) {
            moves.scafoldingBlocks = moves.scafoldingBlocks.filter(id => mayClimbOn(bot, id));
            // Asked as the walk goes, so movements that outlive the limits are free of them. A copy's list is its own.
            moves.exclusionAreasBreak = [...(moves.exclusionAreasBreak ?? []), block => limits.get(bot)?.digPrice?.(block) ?? 0];
            moves.exclusionAreasPlace = [...(moves.exclusionAreasPlace ?? []), block => limits.get(bot)?.putPrice?.(block) ?? 0];
        }
        if (careful.has(bot)) {
            moves.allowParkour = false;
            moves.allowSprinting = false;
        }
    }
}
