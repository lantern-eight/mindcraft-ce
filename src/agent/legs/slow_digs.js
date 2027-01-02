// SPDX-License-Identifier: CC0-1.0
// The time a bot spends on blocks that take it seconds each, as rock does by hand.
//
// Whoever takes a bot that gets no nearer for one that gets nowhere leaves that time out of it: digging on is getting on.
// Three blocks of stone make a step up, and by hand they take twenty seconds. A block never dug through still counts.

const SLOW_MS = 2000; // a dig that takes this long or longer is a slow one

/**
 * @param {object} bot
 * @param {() => number} now
 * @returns {{look: () => void, soFar: () => number, dug: () => number}}
 */
export function createSlowDigs(bot, now) {
    let underWay = null; // the block being dug, and since when
    const soFar = () => (underWay && now() - underWay.at >= SLOW_MS ? now() - underWay.at : 0);
    return {
        /** Sees what the bot is digging: to be called a few times a second. */
        look() {
            const block = bot.targetDigBlock ?? null;
            if (block !== (underWay?.block ?? null)) underWay = block && { block, at: now() };
        },
        /** How long the dig under way has taken, when it is a slow one. */
        soFar,
        /** The block is dug: how long it took, when that was slow. */
        dug() {
            const took = soFar();
            underWay = null;
            return took;
        },
    };
}
