// SPDX-License-Identifier: CC0-1.0
// The last half minute before a death, second by second. Plain code: it keeps what it is handed.

/** How many seconds are kept. */
export const SECONDS = 30;

export class BlackBox {
    constructor(seconds = SECONDS) {
        this.seconds = seconds;
        this.kept = [];
    }

    /**
     * Keeps one moment. The oldest goes when there are too many.
     * @param {number} at - when it was, in milliseconds
     * @param {object} moment - plain data
     */
    put(at, moment) {
        this.kept.push({ at, moment });
        if (this.kept.length > this.seconds) this.kept.shift();
    }

    /**
     * Hands over what is kept, and starts again: what comes next is another life.
     * @param {number} at - when the bot died
     * @returns {object[]} each moment with `t`, the seconds from it to the death (-3.2), oldest first
     */
    take(at) {
        const kept = this.kept;
        this.kept = [];
        return kept.map(({ at: then, moment }) => ({ t: Math.round((then - at) / 100) / 10, ...moment }));
    }
}
