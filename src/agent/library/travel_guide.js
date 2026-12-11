// SPDX-License-Identifier: CC0-1.0
// Where travel asks whether the bot already knows a way.
//
// Every walk in skills.js ends in goToGoal. Before it plans anything, goToGoal calls followKnownWay
// below. With no guide installed that does nothing, and travel is exactly as Mindcraft always had it.
// Another module can install a guide that first walks the bot along a way it remembers; goToGoal then
// carries on from wherever that left the bot, so a guide only ever has to get the bot closer.
//
// The guide may also find that the way is blocked by someone's build. Then the rest of the trip should dig
// nothing: an ordinary path that may dig would tunnel round their wall into what they built. goToGoal hands
// its movements to keepToWay below, which makes them dig nothing after such a verdict.
//
// And before goToGoal plans, a bot with fair legs looks at the ground it is about to step on, if it hasn't
// seen it (legs/fair_legs.js, lookAhead): its first steps must land on ground it has seen. This is done here, after
// any guide has moved the bot and before the planning, so that it needs no hook of its own in skills.js.
//
// And a long walk by a bot with fair legs is made a stretch at a time before goToGoal plans to the goal itself
// (legs/stretches.js): a search for a goal hundreds of blocks off over land the bot has only partly seen
// doesn't finish in time, and a player crossing country heads for a point on the way instead. Between
// stretches the guide is asked again, since the bot may have come within reach of a way it knows. Another
// module can install its own way of making a long walk in place of stretches (setLongWalk). Such a walk may stop
// short to hand the trip back to whoever sent the bot, having said why (`{ handBack }`): goToGoal then ends the
// trip where the bot stands.
//
// With Cartography's map on, a long walk can be routed over the map first (corridor/map_route.js, setMapRoute):
// it is handed the long walk that would have been made, and makes that one where the map can't help.
//
// The setter lives here rather than in skills.js on purpose: skills.js is handed to generated code,
// so a setter there would let that code swap the guide.

import { fairLegsOf } from '../legs/fair_legs.js';
import { walkInStretches } from '../legs/stretches.js';

let guide = null;
let longWalk = walkInStretches;
let mapRoute = null;

/**
 * Installs the way a long walk is made before goToGoal plans to the goal itself, or puts stretches back with
 * null. It is called as walkInStretches is, and like it only ever has to get the bot closer.
 * @param {((bot: object, goal: object, log: Function, options: {between: Function|null}) => Promise<{handBack?: string}|unknown>)|null} fn
 */
export function setLongWalk(fn) {
    longWalk = fn ?? walkInStretches;
}

/**
 * Installs a long walk routed over a map, which goes before the long walk above, or removes it with null. It is
 * called as that is, with that long walk among its options (`longWalk`, to call with the same arguments), and
 * resolves as it does.
 * @param {((bot: object, goal: object, log: Function, options: {between: Function|null, longWalk: Function}) => Promise<{handBack?: string}|unknown>)|null} fn
 */
export function setMapRoute(fn) {
    mapRoute = fn ?? null;
}

/**
 * Installs the guide, or removes it with null.
 * @param {((bot: object, goal: object, log: (bot: object, text: string) => void) => Promise<{noDigging?: boolean}|void>)|null} fn
 */
export function setTravelGuide(fn) {
    guide = fn ?? null;
}

/**
 * Lets the installed guide move the bot towards the goal along a way it knows. Resolves when the guide
 * is done, having moved the bot or not, with what it found about the way (null with no guide). Rejects
 * only when the guide does, which it should do only for a trip that was interrupted. With `handBack`, the long
 * walk stopped to hand the trip back, and goToGoal goes no further.
 * @returns {Promise<{noDigging?: boolean, handBack?: string}|null>}
 */
export async function followKnownWay(bot, goal, log) {
    const way = guide ? (await guide(bot, goal, log)) ?? null : null;
    // Between stretches, the guide is asked again: the bot may have come near a way it knows. Not once the way
    // turned out to be blocked by someone's build: the guide said so already, and that verdict stands.
    const between = guide && !way?.noDigging ? async () => { await guide(bot, goal, log); } : null;
    const walked = mapRoute ? await mapRoute(bot, goal, log, { between, longWalk }) : await longWalk(bot, goal, log, { between });
    if (walked?.handBack) return { ...(way ?? {}), handBack: walked.handBack };
    await fairLegsOf(bot)?.lookAhead(goal);
    return way;
}

/**
 * Shapes the movements the rest of the trip plans with, after what the guide found. A way blocked by
 * someone's build means no digging at all; otherwise they are left as they are.
 * @param {{noDigging?: boolean}|null} way - what followKnownWay resolved to
 * @param {...object} movements - the pathfinder movements goToGoal is about to plan with
 */
export function keepToWay(way, ...movements) {
    if (!way?.noDigging) return;
    for (const moves of movements) moves.canDig = false;
}
