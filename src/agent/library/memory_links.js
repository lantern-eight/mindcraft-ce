// SPDX-License-Identifier: CC0-1.0
// What world memory is handed of this fork's other modules.
//
// World memory (src/agent/memory/) stands by itself: it imports none of this fork's other features, and takes
// what it can use of them as links when it is installed (`installWorldMemory(agent, { links })`). Each link is
// optional, and memory does without the ones it isn't given. This file fills them in from the modules that
// answer them here, so that neither side needs the other to be on: each link asks its module at the moment it
// is called, and a module that is off answers as if nothing were there.
import { fairLegsOf } from '../legs/fair_legs.js';
import { protectorOf } from '../neighbor/enforce.js';
import { placementKind } from '../neighbor/placing.js';
import { requestWatcher } from '../storage/asker.js';
import { chestOwnersOf } from './chest_owners.js';
import { fieldOwnersOf } from './field_owners.js';
import { placeCostAt } from './place_costs.js';
import { setTravelGuide } from './travel_guide.js';
import { shapeForTrip } from './trip_way.js';

// What a spot in a place the bot's legs turned back from costs a remembered way: enough that no way is followed
// into one.
const SHUNNED_PRICE = 20;

/** Whether the bot's legs turned back from this spot and go round it for now (route planning). */
const givenUpAt = (bot, point) => !!fairLegsOf(bot)?.shunnedAt?.(point.x, point.y, point.z);

/**
 * What a spot costs a way the bot remembers: what its routes pay to enter the place (a danger zone), and more
 * in a place its legs turned back from and go round for now. The trail the bot laid going into such a place is
 * the way it just gave up.
 * @param {object} bot
 * @param {{x: number, y: number, z: number}} point
 */
export function wayPriceAt(bot, point) {
    return placeCostAt(bot, point.x, point.y, point.z) + (givenUpAt(bot, point) ? SHUNNED_PRICE : 0);
}

/** The links this fork hands world memory. */
export const memoryLinks = Object.freeze({
    priceAt: wayPriceAt,
    givenUpAt,
    // Whether a remembered block is someone's is good-neighbor rules' question, asked of the bot's protector
    // when the rule is on. With it off, no blocker is anyone's.
    ownerOf: (bot, cell) => protectorOf(bot)?.refusal({ name: cell.name, position: cell, rememberedAt: 0 }) ?? null,
    // Whose a remembered field is, as farming's field book was told.
    fieldOwnerOf: (bot, field) => fieldOwnersOf(bot)(field),
    // Whose a remembered chest is, as chest sorting's chest book was told.
    chestOwnerOf: (bot, thing) => chestOwnersOf(bot)(thing),
    // Who is behind each request: chest sorting's watcher of the messages the agent is answering.
    watchRequests: agent => requestWatcher(agent),
    // Whether a block the bot just placed is to stay or to take down again, as good-neighbor rules judge it.
    // With them off, nothing the bot builds is kept from it: every block is temporary, as without the link.
    placementKind: (bot, block) => (protectorOf(bot) ? placementKind(bot, block) : 'temporary'),
    // A trip told to only walk, or only dig, or only build gets past a blockage on the trail that way.
    shapeMovements: (bot, movements) => shapeForTrip(bot, movements),
    // Travel asks memory's navigator for a known way before it plans a walk.
    useTravelGuide: guide => setTravelGuide(guide),
});
