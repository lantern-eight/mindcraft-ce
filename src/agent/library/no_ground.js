// SPDX-License-Identifier: CC0-1.0
// The solid blocks that are no ground: a body can stand on them, and is hurt by it or dropped by it.
//
// A magma block, a cactus and a campfire burn or prick whoever is on them. A spike (pointed dripstone, a sulfur
// spike, an icicle) is a point, not a floor: a fall onto one hurts more than the same fall onto rock, and one that
// hangs from a roof falls once the block it hangs from is dug. Brittle ice gives way under whoever stays on it.
//
// One list for everything that asks where a body may come to stand: the staircase dug down and the place to fill
// a bucket from (skills.js), the walk off brittle ice (brittle_ice.js), and the sneak at an edge
// (../fairplay/holds.js). Fair legs asks it for the spikes alone, and prices the rest by what the block does
// (the edition seam's `hurtsAt`). Names are Java Edition's; a block's own name is asked of the edition seam
// first, as Bedrock names a magma block `magma`.
import { editionOf } from '../edition/index.js';

export const SPIKES = new Set(['pointed_dripstone', 'sulfur_spike', 'icicle']);
export const NO_GROUND = new Set(['magma_block', 'cactus', 'campfire', 'soul_campfire', 'brittle_ice', ...SPIKES]);

/** A block's name as Java Edition calls it, or null when there is no block. */
export function javaNameOfBlock(bot, block) {
    return block?.name ? editionOf(bot.registry).javaNameOf(bot.registry, block.name) : null;
}

/**
 * Is this block one that nothing should come to stand on, solid as it is?
 * @param {object} bot
 * @param {object|null} block - a block of the bot's world
 */
export function isNoGround(bot, block) {
    return NO_GROUND.has(javaNameOfBlock(bot, block));
}
