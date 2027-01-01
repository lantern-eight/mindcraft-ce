// SPDX-License-Identifier: CC0-1.0
// The blocks round the bot as one look at them gives: each is asked of the world once, however often it is weighed.
//
// What keeps a walk on its feet (holds.js, steer_clear.js) plays each move through in several ways, twenty times a second,
// over the same few blocks. Making a block of the world is the dear part of that.
import { Vec3 } from 'vec3';

/**
 * @param {object} bot
 * @returns {{at: (x: number, y: number, z: number) => object|null, forget: () => void}} the block a place is in, and what begins
 *   the next look
 */
export function blocksOnce(bot) {
    const seen = new Map();
    return {
        at(x, y, z) {
            // A look takes in a few blocks each way, so the last bits of a cell tell it from the others.
            const key = (Math.floor(x) & 1023) | (Math.floor(y) & 1023) << 10 | (Math.floor(z) & 1023) << 20;
            if (!seen.has(key)) seen.set(key, bot.blockAt(new Vec3(x, y, z)));
            return seen.get(key);
        },
        forget() { seen.clear(); },
    };
}
