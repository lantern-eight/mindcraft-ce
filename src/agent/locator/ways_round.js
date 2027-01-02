// SPDX-License-Identifier: CC0-1.0
// Looking for a way to a player who is right over or under the bot, where none is known from where it stands. A person on
// top of a cave their friend is in walks about there until they come on the way down. This does the same: from one spot
// round the player to the next, a look all round at each, and the walk to them is tried again from there. A way down it has
// seen, the top of a stair say, comes before the next spot, and is gone into to see where it leads.
import { across } from './bar.js';

const ABOUT = 32;            // blocks across the ground: a walk that found no way may have ended some way off
const HEIGHT = 4;            // blocks over or under, from here on it is a way up or down that is missing
const RINGS = [8, 16];       // blocks from the player across the ground: the near spots first
const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const AT_SPOT = 4;           // how close to a spot counts as having got there
const INTO = 12;             // ways up or down gone into, at the most
const LIMIT_MS = 180_000;

/**
 * @param {object} world
 * @param {() => {x: number, y: number, z: number}|null} world.target - where the player is now, or null
 * @param {() => {x: number, y: number, z: number}} world.here
 * @param {(to: {x: number, y: number, z: number}) => object[]} world.openings - the ways up or down it knows of,
 *   the best first (openings.js)
 * @param {(to: {x: number, y: number|null, z: number}, close: number) => Promise<void>} world.walk - as seek.js has it
 * @param {(arrow: 'above'|'below'|null) => Promise<void>} world.look - looks all round, and up or down
 * @param {() => boolean} world.stopped
 * @param {(text: string) => void} world.say
 * @param {() => number} [world.now]
 * @returns {(() => Promise<boolean>) & {begun?: true, isAbout: () => boolean}} goes on to the next spot and looks: true when the walk to the player is worth another
 *   try, false when there is no spot left, no time, or the player isn't about over or under the bot
 */
export function waysRound({ target, here, openings, walk, look, stopped, say, now = Date.now }) {
    let spots = null, started = 0, into = 0;
    const been = [];
    // A look over an edge does for the stretch about it.
    const isNew = cell => !been.some(one => one.y === cell.y && Math.hypot(one.x - cell.x, one.z - cell.z) < (cell.edge ? 4 : 1));
    const lost = off => { say(`Looked about for a way ${off > 0 ? 'up' : 'down'} to them and found none.`); return false; };
    /** Whether the player is about over or under the bot, which is when a way is looked for. */
    const isAbout = to => Boolean(to) && across(to, here()) <= ABOUT && Math.abs(to.y - here().y) >= HEIGHT;
    next.isAbout = () => isAbout(target());
    async function next() {
        for (;;) {
            let to = target();
            // A name tag shows only on the screen: turned away from them, it looks round for it.
            if (!to && !stopped()) { await look(null); to = target(); }
            if (!to || stopped()) return false;
            const off = to.y - here().y;
            if (!spots) {
                if (!isAbout(to)) return false;
                next.begun = true;
                spots = RINGS.map(ring => SIDES.map(([x, z]) => ({ x: x * ring, z: z * ring })));
                started = now();
                say(`They are ${off > 0 ? 'above' : 'below'} you, and no way there is known: walking round to look for one.`);
            }
            if (now() - started > LIMIT_MS) return lost(off);
            const way = into < INTO ? openings(to).find(isNew) : null;
            if (way) {
                into++;
                been.push(way);
                // At an edge the bottom shows only from right on it: a block back the ground hides all but the far wall.
                await walk({ x: way.x + 0.5, y: way.y, z: way.z + 0.5 }, way.edge ? 0 : 1);
                if (stopped()) return false;
                if (Math.hypot(way.x + 0.5 - here().x, way.y - here().y, way.z + 0.5 - here().z) > 2) continue;
                await look(off > 0 ? 'above' : 'below');
                return !stopped();
            }
            const ring = spots.find(left => left.length);
            if (!ring) return lost(off);
            const away = spot => Math.hypot(to.x + spot.x - here().x, to.z + spot.z - here().z);
            ring.sort((a, b) => away(a) - away(b));
            const spot = ring.shift();
            await walk({ x: to.x + spot.x, y: null, z: to.z + spot.z }, 2);
            if (stopped()) return false;
            if (away(spot) > AT_SPOT) continue; // no getting there
            await look(null);
            return !stopped();
        }
    }
    return next;
}
