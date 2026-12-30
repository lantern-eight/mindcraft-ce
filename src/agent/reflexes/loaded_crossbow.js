// SPDX-License-Identifier: CC0-1.0
// When a loaded crossbow is about to shoot.
//
//   createCrossbowWatch()             what each crossbow in view was last seen doing
//   watch.due(id, loaded, wait)       whether its bolt may come now, so that a shield goes up against it
//
// A pillager loads its crossbow for a second and a quarter, stands with it loaded for a second or two, shoots, and loads
// again. Whoever holds a shield up through all of that never gets to it, and one that is up only while it loads is down
// for every bolt. So the bot goes at the pillager while it loads and for most of a second after, and stands behind its
// shield from just before the bolt can first come until it has. How long a loaded one waits is the edition's answer
// (loadedWaitMs). Pure: time comes from `now`.

export const RAISE_EARLY_MS = 300;  // a shield blocks a quarter of a second after it goes up
const LATE_MS = 100;                // what the server says comes a tick or two late
const LOOKED_AWAY_MS = 300;         // not seen for this long, it may have loaded, or shot, at any time

/** @param {{now?: () => number}} [options] */
export function createCrossbowWatch({ now = Date.now } = {}) {
    const seen = new Map(); // the mob's id -> { loadedAt: when it was loaded, or null; sawIt: whether the bot saw that; at: when it was last seen }

    return {
        /**
         * Notes what a crossbow is seen doing, and says whether its bolt may come now. One that was loaded when it came in
         * view may shoot at once, or, loaded just then, only after the longest wait. One loaded for longer than it ever waits
         * isn't shooting at anybody it can see.
         * @param {number} id - whose crossbow it is
         * @param {boolean} loaded - whether it is loaded, as seen now
         * @param {{from: number, to: number}} wait - how long a loaded one waits before it shoots, at least and at most
         */
        due(id, loaded, { from, to }) {
            const t = now();
            const before = seen.get(id);
            const watched = Boolean(before) && t - before.at <= LOOKED_AWAY_MS;
            const loadedAt = loaded ? (watched ? before.loadedAt : null) ?? t : null;
            const sawIt = watched && (before.loadedAt === null || before.sawIt);
            for (const [other, { at }] of seen) if (t - at > LOOKED_AWAY_MS) seen.delete(other);
            seen.set(id, { loadedAt, sawIt, at: t });
            return loaded && (!sawIt || t - loadedAt >= from - RAISE_EARLY_MS) && t - loadedAt <= to + LATE_MS;
        },
    };
}
