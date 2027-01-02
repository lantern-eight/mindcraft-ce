// SPDX-License-Identifier: CC0-1.0
// Following a player there is no way to: up on a ledge, down in a cellar. The follow loop (`followEntity`, skills.js) asks
// for the same route again and again, and stands there. This tells when that is so, and has the search that goToPlayer
// uses (`WAYS_TO_PLAYER`, points.js) look for a way, for as long as it is needed and no longer. One is made for a whole
// followPlayer, so what came to nothing is remembered while the player goes in and out of view.
import { ask } from '../framework/index.js';
import { isAir } from '../../utils/mcdata.js';
import { WAYS_TO_PLAYER } from './points.js';

const STUCK_MS = 4000;       // no nearer for this long, and the pathfinder is asked whether there is a way at all
const GAIN = 1;              // blocks nearer that count
const STAYS = 3;             // blocks the player may move and still count as staying put
const MOVED = 2;             // blocks the player moves before a route to them is asked for again
const ON_LEVEL = 3;          // the bot is up (or down) with them when its feet are less than this from theirs in height
const WALKED = 3;            // and blocks it walks there before it asks for a route again
const LOOK_MS = 500;
const ROUTE_MS = 3000;       // how long the pathfinder may look for a route before there is taken to be none
const SEARCH_ROUTE_MS = 1500; // and at each stop of a search: beside the way up it is a short one
const AGAIN_PLAYER = 8;      // blocks the player has to move after a search that found nothing before the next one
const AGAIN_BOT = 16;        // and the bot, which stands by meanwhile

/**
 * Whether the bot knows the ground of every step up or down on a route, or puts it there itself. The planner may lead through
 * what the bot has not seen, and from some way off through the open air, which on the flat is a fair guess, and up to
 * somebody on a ledge is a stair that nobody built.
 * @param {{x: number, y: number, z: number, toPlace?: object[]}[]} path
 * @param {(cell: {x: number, y: number, z: number}) => object|null} known - the block the bot knows of there
 */
export function climbsKnown(path, known) {
    const bears = step => {
        const under = known({ x: Math.floor(step.x), y: Math.floor(step.y) - 1, z: Math.floor(step.z) });
        return Boolean(under) && !isAir(under.name);
    };
    return path.every((step, i) => i === 0 || Math.floor(step.y) === Math.floor(path[i - 1].y) || Boolean(step.toPlace?.length) || bears(step));
}

/**
 * @param {object} bot
 * @param {string} username
 * @param {object} follow
 * @param {number} follow.distance - how far behind the bot stays
 * @param {number} follow.until - when the following ends, in ms
 * @param {(to: {x: number, y: number, z: number}, ms: number) => Promise<object|null>} follow.route - the
 *   pathfinder's last result for the way there from here, after so long at the most
 * @param {(cell: {x: number, y: number, z: number}) => object|null} follow.known - the block the bot knows of there
 * @returns {{where: () => object|null, stuck: () => Promise<boolean>, looking: () => boolean, waiting: () => boolean, search: () => Promise<void>, stop: () => void}|null}
 *   null with nobody to search
 */
export function followWay(bot, username, { distance, until, route, known }) {
    const waysTo = ask(bot, WAYS_TO_PLAYER);
    if (!waysTo) return null;
    const { where, isAbout } = waysTo(username); // in view, by their tag or on the locator bar
    const isSeen = result => result?.status === 'success' && climbsKnown(result.path ?? [], known);
    // The pathfinder's last answer was a whole route, which it is on while it moves, and whether the bot has seen what it
    // climbs. "partial" is a search still going on.
    let onWay = false, seen = false;
    let going = 0;     // when it last said that it is still looking for one, which it does every tick
    const onPath = result => { onWay = result?.status === 'success'; seen = isSeen(result); going = result?.status === 'partial' ? Date.now() : 0; };
    bot.on?.('path_update', onPath);

    let since = null;  // where the player was, how near the bot, and when, since it last got nearer
    let way = null;    // a whole route to them that the pathfinder has found, and where it leads
    let failed = null; // where both were after a search that found nothing
    const spot = ({ x, y, z }) => ({ x, y, z });
    const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    const up = to => apart(to, bot.entity.position) <= distance + 1;

    /** Whether the last search found nothing, and nobody has moved enough since for another: the bot stands by. */
    function waiting() {
        const to = where();
        return Boolean(failed && to) && apart(to, failed.player) < AGAIN_PLAYER && apart(bot.entity.position, failed.me) < AGAIN_BOT;
    }

    /** Whether following gets the bot no nearer to them, so that `search` is to see to it. Asked every turn of the loop. */
    async function stuck() {
        const to = where(), me = bot.entity.position, now = Date.now();
        if (to && up(to)) failed = null;
        if (!to || up(to)) { since = null; return false; }
        const off = apart(to, me);
        const atWork = bot.pathfinder.isMining?.() || bot.pathfinder.isBuilding?.();
        // Up to one right over the bot, a route by a stair it takes to be where it can't see is none: from there the stair is taken to
        // be farther round, and the bot walked in wider and wider circles after it.
        const gets = onWay && (seen || !isAbout());
        if (!since || (gets && bot.pathfinder.isMoving?.() !== false) || atWork || off < since.off - GAIN || apart(to, since.player) > STAYS) {
            since = { off, at: now, player: spot(to) };
            return false;
        }
        // Waited for below, they may still come to where there is a way, a few steps off.
        if (waiting() ? apart(to, failed.asked) < MOVED : now - since.at < STUCK_MS) return false;
        if (failed) failed.asked = spot(to);
        const again = !waiting();
        since = null;
        const found = await route(to, ROUTE_MS);
        if (!found || bot.interrupt_code) return false;
        way = isSeen(found) ? { path: found.path ?? [], to: spot(to) } : null;
        return again || Boolean(way);
    }

    /**
     * Looks for a way until there is one, or none is to be found, or it isn't needed, and goes that way: the caller goes on
     * following. Where the pathfinder has a whole route it is walked in legs. The follow loop's own search begins anew with
     * every turn they or the bot take, and a long one never came to its end.
     *
     * A route is asked for at every stop, and on the way too when they move, and when the bot is on their level: the walk it is on may
     * lead up the very stair it is looking for, and down again on the other side.
     */
    async function search() {
        let asking = false, asked = where(), askedFrom = spot(bot.entity.position);
        const askRoute = async () => {
            const to = where();
            if (!to) return;
            asking = true;
            asked = spot(to);
            askedFrom = spot(bot.entity.position);
            try {
                const found = await route(to, SEARCH_ROUTE_MS);
                way = isSeen(found) ? { path: found.path ?? [], to: asked } : null;
            } finally { asking = false; }
        };
        const near = () => { const to = where(); return Date.now() >= until || Boolean(to && up(to)); };
        const over = () => Boolean(way) || near();
        const next = waysTo(username, { over });
        const isWorthAsking = to => !asked || apart(to, asked) >= MOVED
            || (Math.abs(to.y - bot.entity.position.y) < ON_LEVEL && apart(bot.entity.position, askedFrom) >= WALKED);
        const watch = setInterval(() => {
            const to = where();
            if (bot.interrupt_code || asking || way || !to || !isWorthAsking(to)) return;
            askRoute().catch(error => console.warn('[follow] No answer about a route:', error.message));
        }, LOOK_MS);
        let more = true;
        try {
            while (!over() && !bot.interrupt_code && (more = await next())) if (!over() && !asking) await askRoute();
        } finally { clearInterval(watch); }
        const to = where();
        failed = !more && !over() && next.begun && to ? { player: spot(to), asked: spot(to), me: spot(bot.entity.position) } : null;
        const going = way;
        way = null;
        since = null;
        if (!going?.path.length || bot.interrupt_code || near()) return;
        failed = null;
        const movedOn = () => { const at = where(); return Boolean(at) && apart(at, going.to) > STAYS; };
        await waysTo(username, { over: () => near() || movedOn() }).along(going.path);
        since = null;
    }
    return { where, stuck, looking: () => Date.now() - going < LOOK_MS, waiting, search, stop: () => bot.removeListener?.('path_update', onPath) };
}
