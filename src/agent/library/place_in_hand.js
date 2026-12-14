// SPDX-License-Identifier: CC0-1.0
// A click to place goes out only while the bot still holds what it meant to place.
//
// mineflayer's placing looks at the point it will click and then sends the click. The look takes time: under
// fair play the head turns no faster than a player's (turn_speed.js), up to most of a second for a long turn.
// Whatever asked for the block can change its mind in that time, as the pathfinder does when a path reset puts a
// tool in the bot's hand to dig with. A player who has switched to another item doesn't finish the click they
// started with the block. So the look is made here, before mineflayer's placing, and when the hand holds
// something else once it is done, the placing ends there, with an error like any other failed placing. Where
// mineflayer's placing can be told not to look again (Java's), it is; where it can't (the Bedrock adapter's), its
// own look finds the head already turned.
import { Vec3 } from 'vec3';

/**
 * The point on the clicked block that a placing clicks, from the block's corner, as mineflayer works it out: the
 * middle of the face, a `delta` given instead, and on a side face a `half` asked for moved up or down.
 * @param {{x: number, y: number, z: number}} faceVector
 * @param {{delta?: object, half?: string}} options
 * @param {{top: number, bottom: number}} halves - how high on a side face the top and bottom halves are clicked
 */
export function clickPointOf(faceVector, options = {}, halves = JAVA_HALVES) {
    if (options.delta) return new Vec3(options.delta.x, options.delta.y, options.delta.z);
    const point = new Vec3(0.5 + faceVector.x * 0.5, 0.5 + faceVector.y * 0.5, 0.5 + faceVector.z * 0.5);
    if (point.y === 0.5 && halves[options.half] !== undefined) point.y = halves[options.half];
    return point;
}
export const JAVA_HALVES = { top: 0.75, bottom: 0.25 };
export const BEDROCK_HALVES = { top: 0.9, bottom: 0.1 };

/**
 * Has the bot's low-level placing look first, and end without a click when the hand changed during the look.
 * @param {object} bot
 * @param {object} [options]
 * @param {{top: number, bottom: number}} [options.halves] - where the edition's placing clicks a half
 * @param {boolean} [options.canSkipLook] - whether the placing takes `forceLook: 'ignore'`
 */
export function placeInHand(bot, { halves = JAVA_HALVES, canSkipLook = true } = {}) {
    const generic = bot._genericPlace?.bind(bot);
    if (!generic || typeof bot.lookAt !== 'function') return;
    bot._genericPlace = async function (referenceBlock, faceVector, options = {}) {
        // A placing told not to look, one from the off-hand, or one with no block to look at, is left as it is. So is
        // a click that uses a block and places nothing (`itemUseLifecycle` false: the Bedrock adapter's
        // `activateBlock`, and its bucket filled from a liquid), whatever is in hand.
        if (options.forceLook === 'ignore' || options.offhand || options.itemUseLifecycle === false || !referenceBlock?.position || !faceVector)
            return generic(referenceBlock, faceVector, options);
        const held = bot.heldItem?.type ?? null;
        const point = clickPointOf(faceVector, options, halves);
        try {
            await bot.lookAt(referenceBlock.position.offset(point.x, point.y, point.z), options.forceLook);
        } catch (error) {
            // Where the placing looks again by itself, a look that fails here is its to deal with.
            if (canSkipLook) throw error;
        }
        if ((bot.heldItem?.type ?? null) !== held) throw new Error('The block to place is no longer in hand');
        return generic(referenceBlock, faceVector, canSkipLook ? { ...options, forceLook: 'ignore' } : options);
    };
}
