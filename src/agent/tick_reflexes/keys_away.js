// SPDX-License-Identifier: CC0-1.0
// Turning a bot from a side by its walking keys, for a game whose server moves the player itself.
//
// The lava guard (reflexes.js) keeps the bot out of lava beside it by changing the bot's own speed. A Java server
// takes that: it goes by where the client says the player is. A Bedrock server steps the player from the keys the
// client says are held, and puts a bot that moved in any other way back where the keys took it. So there the guard
// holds other keys for the tick: of the ways a player can walk with the camera where it is, the one nearest to the way
// the bot is walking that doesn't go toward the lava.
//
// The keys anything asked for stay as they were asked for. What changes is only what the game reads of them
// (`bot.controlState`), and only until the next tick, when the guard looks again.

const AWAY = 0.3;   // how much of a step goes away from the side, at least, where there is good ground to go away to
const ALONG = 0.1;  // and the most of one that may go toward it where there isn't
const WALKING = ['forward', 'back', 'left', 'right', 'sprint'];

/**
 * The keys that turn a walk from the sides given.
 * @param {number} yaw - the way the bot faces, in mineflayer's radians (0 is north, turning left)
 * @param {object} asked - the walking keys as they are held now
 * @param {{x: number, z: number, away: boolean}[]} sides - each side to turn from, as -1, 0 or 1 along x and z, and
 *   whether to go away from it or only not toward it
 * @returns {{forward: boolean, back: boolean, left: boolean, right: boolean, sprint: boolean}}
 */
export function keysFrom(yaw, asked, sides) {
    const ways = [];
    for (const ahead of [1, 0, -1]) for (const right of [0, 1, -1]) {
        const length = Math.hypot(ahead, right) || 1;
        ways.push({
            ahead, right,
            x: (-Math.sin(yaw) * ahead + Math.cos(yaw) * right) / length,
            z: (-Math.cos(yaw) * ahead - Math.sin(yaw) * right) / length,
        });
    }
    const toward = (way, side) => Math.max(side.x ? way.x * side.x : -1, side.z ? way.z * side.z : -1);
    const wanted = ways.find(way => way.ahead === Number(Boolean(asked.forward)) - Number(Boolean(asked.back))
        && way.right === Number(Boolean(asked.right)) - Number(Boolean(asked.left)));
    const score = way => way.x * wanted.x + way.z * wanted.z - 0.2 * sides.reduce((sum, side) => sum + toward(way, side), 0);
    const best = ways.filter(way => sides.every(side => toward(way, side) <= (side.away ? -AWAY : ALONG)))
        .sort((a, b) => score(b) - score(a))[0] ?? { ahead: 0, right: 0 };
    return { forward: best.ahead > 0, back: best.ahead < 0, left: best.right < 0, right: best.right > 0, sprint: false };
}

/**
 * @param {object} bot - a bot whose server moves the player (the edition seam's `serverMovesPlayer`)
 * @returns {{turnFrom: (sides: object[]) => void, letGo: () => void, stop: () => void}} `turnFrom` holds the keys of `keysFrom` in place
 *   of the ones asked for, `letGo` puts the game back to reading those,
 *   and `stop` gives the bot its own keys back
 */
export function createKeysAway(bot) {
    let held = null, inner = null, outer = null;
    // The game reads the keys off `bot.controlState` at each tick, so that is what is stood in for.
    const standIn = () => {
        if (bot.controlState === outer) return;
        inner = bot.controlState;
        outer = {};
        const keys = inner;
        for (const key of Object.keys(keys))
            Object.defineProperty(outer, key, { enumerable: true, get: () => (held && WALKING.includes(key) ? held[key] : keys[key]), set: on => { keys[key] = on; } });
        bot.controlState = outer;
    };
    return {
        turnFrom(sides) {
            standIn();
            held = keysFrom(bot.entity.yaw, inner, sides);
        },
        letGo() { held = null; },
        stop() {
            held = null;
            if (outer && bot.controlState === outer) bot.controlState = inner;
        },
    };
}
