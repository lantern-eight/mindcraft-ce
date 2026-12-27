// SPDX-License-Identifier: CC0-1.0
// Going to a player the bot can't see, by the locator bar: the way a player does it. It walks the way the dot shows, reads
// the bar again as it goes, and stops as soon as the player is in view or their name tag shows. Beside them on the map and
// not at their height, it looks round, up or down, and goes on toward their height.
//
// It walks by the point the server gave, which is finer than what the bar shows. What it says of it is only what the bar
// does (bar.js). A player who leaves the bar is not gone after: where they were last is not where they are.
import { across, arrowOf, pointOf, readMark } from './bar.js';

const LEG = 128;          // blocks: how far one walk goes where only the way is known
const BESIDE = 16;        // blocks across: from here on their height counts
const NEAR_MAP = 12;      // how close across the ground the walk goes before that
const CLOSE = 2;          // how close it goes to the point itself
const LOOK_MS = 500;      // how often the bar and the view are looked at on the way
const GAIN = 4;           // blocks nearer that count as getting somewhere
const MOVED = 16;         // blocks the player may move, at the least, before the walk is planned anew
const TRIES = 3;          // walks in a row that bring it no nearer
const LIMIT_MS = 600_000;

/**
 * @param {string} name - the player's name
 * @param {object} world
 * @param {() => object|null} world.mark - the player on the bar now, or null
 * @param {() => object|null} world.inView - the player's entity once the bot sees them or their tag, or null
 * @param {() => {x: number, y: number, z: number}} world.here
 * @param {(to: {x: number, y: number|null, z: number}, close: number) => Promise<void>} world.walk - walks to within
 *   `close` of a point, across the ground alone when `y` is null. A walk that finds no way just ends
 * @param {() => void} world.halt - ends that walk
 * @param {(arrow: 'above'|'below'|null) => Promise<void>} world.look - looks all round, and up or down
 * @param {() => boolean} world.stopped
 * @param {(text: string) => void} world.say
 * @param {() => number} [world.now]
 * @returns {Promise<object|null>} the player's entity, or null
 */
export async function seek(name, { mark, inView, here, walk, halt, look, stopped, say, now = Date.now }) {
    let at = mark();
    if (!at) {
        say(`${name} is out of view, not on the locator bar, and no name tag of theirs shows. They may be sneaking, or in another dimension. Ask them where they are.`);
        return null;
    }
    say(`${name} is out of view. The locator bar shows them ${readMark(at, here())}: going that way.`);
    const started = now();
    let misses = 0;
    while (now() - started < LIMIT_MS) {
        const seen = inView();
        if (seen) return seen;
        if (stopped()) return null;
        at = mark();
        if (!at) { say(`${name} is no longer on the locator bar, and is not in view: stopped going there.`); return null; }

        const from = { ...here() }, to = pointOf(at, from, LEG), target = at;
        const beside = to.y !== null && across(at, from) <= BESIDE;
        const left = p => Math.hypot(to.x - p.x, to.z - p.z, beside ? to.y - p.y : 0);
        const before = left(from);
        let halted = false;
        const watch = setInterval(() => {
            if (stopped()) return; // whoever stopped it has ended the walk, and the next one is not this one's to end
            const next = mark();
            const off = next && next.heading === undefined && target.heading === undefined ? Math.hypot(next.x - target.x, next.z - target.z) : 0;
            // Of one far off, a few steps to the side change nothing about the way there.
            if (!next || inView() || (next.heading === undefined) !== (target.heading === undefined) || off > Math.max(MOVED, before / 4)) { halted = true; halt(); }
        }, LOOK_MS);
        try { await walk(beside ? to : { ...to, y: null }, beside ? CLOSE : NEAR_MAP); }
        finally { clearInterval(watch); }
        if (stopped()) return null;
        if (inView()) continue;
        const gained = before - left(here()) >= GAIN;
        misses = gained ? 0 : halted ? misses : misses + 1;
        // On the way across the land the walk looks about by itself. Beside them, or getting nowhere, a look is worth it.
        const shown = mark();
        if (shown && (!gained || across(shown, here()) <= BESIDE)) await look(arrowOf(shown, here()));
        if (misses >= TRIES && !inView()) {
            const last = mark();
            say(last ? `Could not get to ${name}: the locator bar shows them ${readMark(last, here())}, and you found no way that gets any nearer.`
                : `${name} is no longer on the locator bar, and is not in view.`);
            return null;
        }
    }
    say(`Could not get to ${name} in ${LIMIT_MS / 60_000} minutes.`);
    return null;
}
