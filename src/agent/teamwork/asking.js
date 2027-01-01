// SPDX-License-Identifier: CC0-1.0
// When a helper with nothing to do asks its lead for work: plain code over the clock. A player who stands about asks what they can
// do, and asks less and less when nothing comes of it. What it asks wakes nobody (leader.js), so it costs no request.
const MINUTE = 60_000;
export const FIRST_MS = 3 * MINUTE, LONGEST_MS = 60 * MINUTE;

export function createAsking({ now = Date.now } = {}) {
    let since = null, asks = 0; // since when it has had nothing to do, or asked last; and how often it has asked since it was given work
    return {
        /** It was given something to do. */
        given() { since = null; asks = 0; },
        /** Someone spoke to it: whatever they said, it doesn't ask in the same breath. */
        spokenTo() { since = null; },
        /**
         * @param {boolean} free - whether it has nothing to do, and can ask
         * @returns {boolean} whether it asks now
         */
        due(free) {
            if (!free) { since = null; return false; }
            since ??= now();
            if (now() - since < Math.min(FIRST_MS * 2 ** asks, LONGEST_MS)) return false;
            asks++;
            since = now();
            return true;
        },
    };
}
