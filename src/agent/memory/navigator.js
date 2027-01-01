// SPDX-License-Identifier: CC0-1.0
// The navigator: long trips follow the trail the bot has walked.
//
// The pathfinder plans over blocks. That works well for a short walk and badly for a long one: down a
// winding cave or round a hill it runs out of thinking time, and travel then falls back to digging in a
// straight line at the target. But the bot often knows a way already, because it walked it. The trail
// (trail.js) is that way, as a string of spots a few blocks apart.
//
// The navigator joins the two. It asks the trail for a route, then asks the pathfinder for one short
// hop at a time along it: to the farthest spot ahead it can reach without digging or placing anything.
// The pathfinder still does all the stepping, jumping, swimming and door-opening; the navigator only
// chooses where the next hop ends. Where the trail stops short of the target, ordinary travel takes
// over from there, and where the bot knows no way at all, travel works exactly as before.
//
// It is fair by construction: a route is made only of spots the bot itself has stood on.
//
// The deciding is kept apart from the walking. `createNavigator` works on the memory store and a small
// set of "legs" it is handed, so its tests need no game. `pathfinderLegs` is the real pair of legs.
import pf from 'mineflayer-pathfinder';
import { cancellable, keepMovements } from '../action_context.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const NOT_FOLLOWED = reason => ({ followed: false, reason });
const spot = p => `${Math.floor(p.x)}, ${Math.floor(p.y)}, ${Math.floor(p.z)}`;
// Blocks that fall: one across a way the bot walked most likely fell there, and a player would dig it out.
const FALLS = /^(gravel|sand|red_sand|suspicious_sand|suspicious_gravel|[a-z_]*concrete_powder)$/;
// How many times a trip re-plans round links that memory says are walled up, before it sets off anyway.
const WALL_CHECKS = 4;
// When the way can't be pushed through to the next spots, how many spots further along it an ordinary path (one
// that may dig) is tried to, and how long each is thought about. See `follow`.
const REJOIN_AHEAD = [4, 8, 16];
const REJOIN_MS = 3000;
// An ordinary path past a blockage is a few steps round or through it: it may be this many blocks longer than
// `detourLimit` times the stretch of the way it stands in for, and no more. A path longer than that (round the
// far end of a wall, under it) is no way back onto the old way, and the trip is left to ordinary travel.
const PUSH_SLACK = 8;
// The search for such a path measures in straight lines between cells, and the bot stands somewhere within one.
const WITHIN_SLACK = 2;
// A hop the quick check couldn't plan, with nothing remembered in the way, is checked once more with this much
// thinking time before the link is marked blocked; and then only for UNSEEN_BLOCK_MS. See `follow`.
const RECHECK_MS = 1500;
const UNSEEN_BLOCK_MS = 10 * 60 * 1000;
// Rejoining the trail from off it: how far away a spot on it may be, how long each try is thought about, how
// many spots are tried and how far apart they must be, and how many times one trip does it. Off the trail the
// bot is taken to make about OFF_TRAIL_SPEED blocks a second, to weigh a near spot against one further along.
const REJOIN_REACH = 96;
const REJOIN_FAR_MS = 4000;
const REJOIN_TRIES = 3;
const REJOIN_SPREAD = 16;
const MAX_REJOINS = 2;
// A spot that couldn't be reached is not tried again for this long: travel asks the navigator again between
// stretches of a long walk, and each try costs seconds of thinking.
const REJOIN_AGAIN_MS = 2 * 60 * 1000;
const OFF_TRAIL_SPEED = 2;
const TRAIL_SPEED = 5; // and about this fast along it, to tell how long a way on from a spot is, in blocks

/**
 * Reads a fixed spot out of a pathfinder goal, or null when the goal has none: following something that
 * moves, moving away from a spot, or a goal with no height. Those are left to ordinary travel, and so is a
 * climb out of a hollow, which may end elsewhere than its spot (corridor/out_goal.js), and a walk to where a block can
 * be placed from (build_plans/stand.js): that ends in certain cells round its spot, and to be near the spot is not to be there.
 * @returns {{x:number,y:number,z:number,range:number}|null}
 */
export function targetOf(goal) {
    if (!goal || goal.entity || goal.goal || goal.goals || goal.climbsOut || goal.stands) return null;
    const { x, y, z } = goal;
    if (![x, y, z].every(Number.isFinite)) return null;
    return { x, y, z, range: Number.isFinite(goal.rangeSq) ? Math.sqrt(goal.rangeSq) : 0 };
}

/**
 * @param {object} options
 * @param {object} options.memory - the open memory: its `trail`, and its `things` and `cells` when it has them
 * @param {object} options.legs - how the bot moves:
 *   `position()` where it stands; `interrupted()` whether it was told to stop;
 *   `canWalkTo(point, budgetMs)` whether a walk there needs no digging or placing;
 *   `walkTo(point, within)` that walk, to within that many blocks (1 when left out); `pushThrough(point, budgetMs, atMost)` an ordinary walk there, which may dig,
 *   by a path of at most that many blocks, resolving to whether it got there
 * @param {(name: string) => boolean} [options.blocksWay] - is a remembered block of this name solid,
 *   so that it stands in the way? Without it, memory of walls is not consulted
 * @param {(name: string) => boolean} [options.isDoor] - is it a door or gate, which may be shut? Only used
 *   to name what blocks a way
 * @param {(cell: {x:number,y:number,z:number,name:string}) => ({why: string, text: string}|null)} [options.ownerOf] -
 *   is a remembered block someone's (good-neighbor rules, `refusal`)? A way blocked by someone's block is
 *   not dug past or round. Without it, every blocker is treated as one a player would dig out
 * @param {(point: object) => number} [options.priceAt] - what a spot costs a route to be in (route_search.js),
 *   or none. A way that goes deeper into a priced place is left to ordinary travel, which goes round it
 * @param {(point: object) => boolean} [options.givenUpAt] - is a spot in a place the bot turned back from and
 *   goes round for now? A way that ends in one is left to ordinary travel, from inside the place too
 * @param {number} [options.hopReach] - how far ahead one hop may end, in blocks. The pathfinder plans
 *   this far quickly and reliably
 * @param {number} [options.lookAhead] - how many spots ahead to look for a short cut
 * @param {number} [options.planMs] - thinking time allowed for one "can I walk there?"
 * @param {number} [options.ledgePlanMs] - the same for a hop up a ledge, which has to look along it for a step
 * @param {number} [options.startReach] - the bot must be this close to the trail to join it
 * @param {number} [options.arriveWithin] - a route that ends this close to the target ends "there". The
 *   trail's spacing and a block's width more: a walk drops a crumb every four blocks and stops anywhere in the
 *   block it was sent to, so a place the bot walked to has its last crumb up to that far from the block's corner
 * @param {number} [options.minGain] - a route that ends short must bring the bot this much closer,
 * @param {number} [options.detourLimit] - and may be at most this many times longer than what it gains
 */
export function createNavigator({ memory, legs, blocksWay = null, isDoor = () => false, ownerOf = () => null, priceAt = null, givenUpAt = null,
    hopReach = 20, lookAhead = 32, planMs = 200, ledgePlanMs = 1500, startReach = 8, arriveWithin = 5.5, minGain = 8, detourLimit = 1.5, maxDetours = 3 } = {}) {
    const { trail } = memory;
    const now = memory.now ?? Date.now;
    let busy = false;
    const rejoinFailedAt = new Map(); // crumb id -> when the walk to it failed

    /** How long a route is, in blocks. */
    const lengthOf = points => points.slice(1).reduce((sum, point, i) => sum + dist(points[i], point), 0);

    // Does a route go deeper into a place the bot's routes pay to enter (a danger zone, a protected area)?
    // Then it isn't followed: every hop would have to come back to the trail inside the place. Ordinary travel
    // prices those places and goes round them. Going down the price, out of one, is no reason to leave the trail.
    // The walk from where the bot stands onto the route counts: a way that starts inside a place priced the
    // same all through goes up nowhere along itself, and joining it from outside is walking in.
    const RISE_ALLOWED = 1; // about a block's walk
    const climbs = (here, points) => {
        let rise = 0, last = priceAt(here);
        for (let i = 0; i < points.length && rise <= RISE_ALLOWED; i++) {
            const price = priceAt(points[i]);
            rise += Math.max(0, price - last);
            last = price;
        }
        return rise > RISE_ALLOWED;
    };

    // Does a route end in a place the bot turned back from? Then it is the way the bot just gave up, or part of
    // it, and isn't followed, from inside the place either: the price is the same all through such a place, so
    // a way deeper in from just inside it climbs nothing. A way that ends outside it is one out, and is kept.
    const givenUp = points => !!givenUpAt?.(points[points.length - 1]);

    /**
     * Does the bot remember a wall on the straight line from a spot to the target?
     *
     * A crumb two blocks from the target can be on the far side of a wall, and then it is no way there
     * at all. So can a crumb twenty blocks from it, in the tunnel next door. Memory knows: the bot saw
     * that wall as it walked past. The line is followed at foot and head height, a step up or down
     * allowed, the way the ground rises and falls. A cell the bot never saw counts as open, so this
     * only ever rules a spot out on what was really seen. The whole line is checked, up to `reach`:
     * a check of only the first few blocks misses a wall the line meets at a shallow angle.
     */
    function facesWall(from, target, reach = 64) {
        return Boolean(wallOnLine(from, target, { reach, skipTarget: true }));
    }

    /**
     * The first remembered block on the straight line from a spot to another that leaves no room to pass
     * (see facesWall), as {x, y, z, name}, or null. `skipTarget` leaves the target's own cell out: a target
     * may well be a block, such as a chest. `solid` says which remembered blocks stand in the way.
     */
    function wallOnLine(from, target, { reach = 64, skipTarget = false, solid = solidAt } = {}) {
        if (!blocksWay || !memory.cells) return null;
        const flat = Math.hypot(target.x - from.x, target.z - from.z);
        if (flat < 0.5) return null;
        const targetCell = `${Math.floor(target.x)},${Math.floor(target.z)}`;
        let level = Math.floor(from.y + 0.2);
        for (let walked = 0.5; walked <= Math.min(flat, reach); walked += 0.5) {
            const x = Math.floor(from.x + (target.x - from.x) * (walked / flat));
            const z = Math.floor(from.z + (target.z - from.z) * (walked / flat));
            if (skipTarget && `${x},${z}` === targetCell) break;
            const open = [level, level + 1, level - 1].find(y => !solid(x, y, z) && !solid(x, y + 1, z));
            if (open === undefined) {
                const y = solid(x, level, z) ? level : level + 1;
                return { x, y, z, name: memory.cells.read(x, y, z) };
            }
            level = open;
        }
        return null;
    }
    /**
     * Is the way straight to a target open ground the bot remembers all of, short enough to plan in one go?
     *
     * Then it needs no way it walked before. Every column of the line has to be known, from the bot to where it is
     * near enough: ground it saw the top of, with nothing it remembers at head height over it, a step up or down from
     * one to the next at most. A wall, a drop, water or ground it never saw between them leaves the trail its say.
     */
    function openWay(from, target) {
        if (!blocksWay || !memory.cells) return false;
        const flat = Math.hypot(target.x - from.x, target.z - from.z);
        if (dist(from, target) > hopReach + target.range) return false;
        const open = (x, y, z) => { const name = memory.cells.read(x, y, z); return name === null ? memory.cells.seenOpen(x, y, z, 1) : !blocksWay(name); };
        let level = Math.floor(from.y + 0.2);
        for (let walked = 0.5; walked <= flat - Math.max(target.range, 0.5); walked += 0.5) {
            const x = Math.floor(from.x + (target.x - from.x) * (walked / flat));
            const z = Math.floor(from.z + (target.z - from.z) * (walked / flat));
            const stand = [level, level + 1, level - 1].find(y => solidAt(x, y - 1, z) && open(x, y, z) && !solidAt(x, y + 1, z));
            if (stand === undefined) return false;
            level = stand;
        }
        return Math.abs(level - Math.floor(target.y)) <= 1;
    }
    // A remembered block that stands in the way.
    function solidAt(x, y, z) {
        const name = memory.cells.read(x, y, z);
        return name != null && blocksWay(name);
    }
    // A remembered block in the way that someone put up since: the bot saw it appear where it had seen
    // something else (world memory's 'built' tag), or built it itself to stay ('kept'). Across a link the bot
    // walked, that is a way walled up since. Any other remembered block is no such sign: a straight line
    // between two spots on the trail can clip a corner the bot really walked round.
    const builtAt = (x, y, z) => solidAt(x, y, z) && Boolean(memory.cells.belongsToSomeone?.(x, y, z));

    // A door or gate on the straight line between two spots, as {x, y, z, name}, or null: when a hop fails
    // there and no wall is remembered, it is most likely shut.
    function doorOnLine(from, to) {
        if (!memory.cells) return null;
        const flat = Math.hypot(to.x - from.x, to.z - from.z);
        const level = Math.floor(from.y + 0.2);
        for (let walked = 0.5; walked <= flat; walked += 0.5) {
            const x = Math.floor(from.x + (to.x - from.x) * (walked / flat));
            const z = Math.floor(from.z + (to.z - from.z) * (walked / flat));
            for (const y of [level, level + 1]) {
                const name = memory.cells.read(x, y, z);
                if (name && isDoor(name)) return { x, y, z, name };
            }
        }
        return null;
    }

    /** Who put up a block memory knows is someone's, in words: the bot itself (for whom), or someone else. */
    function whoBuilt({ x, y, z }) {
        if (memory.cells.tagOf(x, y, z) !== 'kept') return 'someone built';
        const owner = memory.cells.ownerOf?.(x, y, z);
        return owner ? `I built for ${owner}` : 'I built to keep';
    }

    /**
     * What blocks a link, in words for the model, and whether it is someone's. Only what the bot remembers
     * seeing is named: a blocker it never saw is "something I can't see from here".
     * `own` is the bot's own work, built for nobody.
     * @returns {{text: string, someones: boolean, own?: boolean}}
     */
    function blockerOf(from, to) {
        // Something seen put up there first, then anything remembered in the way.
        const built = wallOnLine(from, to, { solid: builtAt });
        if (built) {
            const { x, y, z } = built, own = memory.cells.tagOf(x, y, z) === 'kept' && !memory.cells.ownerOf?.(x, y, z);
            return { text: `${built.name} ${whoBuilt(built)}`, someones: Boolean(ownerOf(built)), own };
        }
        const wall = wallOnLine(from, to);
        if (wall) {
            const owner = ownerOf(wall);
            if (owner?.why === 'area') return { text: `${wall.name} in a protected area`, someones: true };
            if (owner?.why === 'built') return { text: `${wall.name} someone built`, someones: true };
            if (owner) return { text: `${wall.name}, which isn't natural ground, so someone's`, someones: true };
            if (FALLS.test(wall.name)) return { text: `${wall.name} that fell in`, someones: false };
            return { text: wall.name, someones: false };
        }
        const door = doorOnLine(from, to);
        if (door) return { text: `a shut ${door.name}`, someones: false };
        return { text: `something I can't see from here`, someones: false, unseen: true };
    }

    /**
     * The first link on a route that memory says someone has walled up since the bot walked it, as an index
     * into `points`, or -1. Asked of memory alone, before setting off: no path search, nothing read from the
     * world. (The idea is akarkin1's dry scan of a route, which asked the pathfinder about every hop.)
     */
    function walledLink(points) {
        for (let i = 0; i + 1 < points.length; i++) {
            if (points[i].id == null || points[i + 1].id == null) continue;
            if (walledUp(points[i], points[i + 1])) return i;
        }
        return -1;
    }
    // A link is walled up when the straight line between its two spots is blocked by something seen built,
    // and so are both L-shaped ways between them (along x then z, and along z then x). Round a corner the
    // straight line clips the inside of the bend, but the bot walked one of the L-shaped ways; a wall built
    // across a corridor blocks all three.
    function walledUp(a, b) {
        const blocked = (from, to) => Boolean(wallOnLine(from, to, { reach: Infinity, solid: builtAt }));
        if (!blocked(a, b)) return false;
        const viaX = { x: b.x, y: a.y, z: a.z }, viaZ = { x: a.x, y: a.y, z: b.z };
        return (blocked(a, viaX) || blocked(viaX, b)) && (blocked(a, viaZ) || blocked(viaZ, b));
    }

    /**
     * Where a trip to `target` could end, best first: `arrives` when being there is as good as being
     * at the target, otherwise a spot that only gets the bot closer.
     */
    function endsFor(target) {
        // A chest seen through a gap from one tunnel may be nearer, as the crow flies, to a crumb in the
        // next tunnel over. The crumb it was seen from is the one known to lead to it.
        const thing = memory.things?.get(target.x, target.y, target.z);
        const seenFrom = thing?.from != null ? trail.get(thing.from) : null;
        if (seenFrom) return [{ crumb: seenFrom, arrives: true }];
        // Otherwise the nearest few crumbs, leaning towards the target's own level (the floor above is
        // close in a straight line and often a long walk), leaving out any that face a remembered wall.
        // Close by is looked at first because that is quick however long the trail has grown; the whole
        // trail is only searched when nothing near the target will do.
        const ends = [], tried = new Set();
        for (const [maxDistance, tries] of [[48, 4], [Infinity, 2]]) {
            for (let i = 0; i < tries; i++) {
                const crumb = trail.nearest(target, { maxDistance, levelWeight: 2, filter: c => !tried.has(c.id) });
                if (!crumb) break;
                tried.add(crumb.id);
                if (facesWall(crumb, target)) continue;
                ends.push({ crumb, arrives: dist(crumb, target) <= target.range + arriveWithin });
            }
            if (ends.length) break;
        }
        return ends;
    }

    /**
     * The route worth following from `here` towards `target`, or null when ordinary travel should do it.
     * @returns {{points: object[], end: object, arrives: boolean, seconds: number}|null} `arrives` when the end of the
     *   way is as good as the target
     */
    function plan(here, target) {
        if (!trail.size || dist(here, target) <= target.range) return null;
        // Where to join. The crumb the bot is at is linked to the ground it just walked. After a
        // teleport or a respawn that crumb is new and linked to nothing, so the nearest older one is
        // tried as well.
        const starts = [];
        const current = trail.current != null ? trail.get(trail.current) : null;
        if (current && dist(here, current) <= startReach) starts.push(current);
        // Not one the bot remembers a wall between it and: the nearest crumb may be in the next tunnel over.
        const near = trail.nearest(here, { maxDistance: startReach, levelWeight: 2, filter: crumb => crumb.id !== current?.id && !facesWall(here, crumb, startReach) });
        if (near) starts.push(near);

        const ends = endsFor(target);
        for (const { crumb: end, arrives } of ends) {
            for (const start of starts) {
                if (start.id === end.id) break; // already standing where this route would end
                const route = trail.route(start.id, end.id);
                if (!route || route.points.length < 2) continue;
                if (!arrives) {
                    // A route that ends short is only worth it when it is a fairly direct way to get
                    // much closer. Otherwise the bot would walk a long way round to a spot from which
                    // ordinary travel still has most of the trip to do.
                    const gain = dist(here, target) - dist(end, target);
                    if (gain < minGain || lengthOf(route.points) > detourLimit * gain) continue;
                }
                // A route that arrives ends at the target, a few blocks on from its last crumb: in that place too.
                if ((priceAt && climbs(here, route.points)) || givenUp(route.points) || (arrives && givenUpAt?.(target))) continue;
                return { points: route.points, end, arrives, seconds: route.seconds };
            }
        }
        // No spot near the target is joined to here: the way there went down a cliff, say, that no one
        // climbs back up. The trail is then followed as far as it joins, to its spot nearest the target,
        // when that is a fairly direct way to get much closer; ordinary travel does the rest. Not to a spot
        // with a remembered wall between it and the target, as for a whole route. Only for a place the bot
        // has stood at: a trip into new country is left as it was.
        for (const start of ends.some(end => end.arrives) ? starts : []) {
            const route = trail.nearestJoined(start.id, target, { filter: crumb => !facesWall(crumb, target) });
            if (!route || route.points.length < 2) continue;
            const end = trail.get(route.ids.at(-1));
            const gain = dist(here, target) - dist(end, target);
            if (gain < minGain || lengthOf(route.points) > detourLimit * gain) continue;
            if ((priceAt && climbs(here, route.points)) || givenUp(route.points)) continue;
            return { points: route.points, end, arrives: false, seconds: route.seconds };
        }
        return null;
    }

    // A hop that goes up a ledge on the way has to look along it for the step up: it gets longer to think.
    const thinkFor = (points, from, to) => (points.slice(from + 1, to + 1).some(point => point.ledge) ? ledgePlanMs : planMs);

    /**
     * Where the next hop could end, best first. `at` is the spot on the route the bot has reached, or
     * -1 before it has joined the route.
     */
    function candidates(points, at, pos, shortCuts) {
        const last = points.length - 1;
        // The farthest spot within a hop's length along the route. This one is almost always walkable:
        // it is ground the bot crossed. It stops at the top of a ledge: the climb there is a hop of its own, to
        // the spot the bot jumped down from, so the step up is looked for where the ledge is. (A short cut past
        // the ledge may still be tried first, with the ledge's thinking time.)
        let stride = at + 1;
        let along = at < 0 ? dist(pos, points[0]) : dist(points[at], points[at + 1]);
        while (stride < last && !points[stride].ledge && along + dist(points[stride], points[stride + 1]) <= hopReach) {
            along += dist(points[stride], points[stride + 1]);
            stride++;
        }
        // A short cut: a spot farther along the route that is close in a straight line, where the route
        // doubles back or zigzags. Worth one try; when rock is in the way the stride is used instead.
        let shortCut = -1;
        if (shortCuts) {
            for (let j = Math.min(at + lookAhead, last); j > stride; j--) {
                if (dist(pos, points[j]) <= hopReach) { shortCut = j; break; }
            }
        }
        return { shortCut, order: [...new Set([shortCut, stride, at + 1])].filter(index => index > at) };
    }

    /** The farthest spot in (from, to] the bot is standing at, or `from` when it is at none of them. */
    function passed(points, from, to, pos) {
        for (let index = to; index > from; index--) if (dist(pos, points[index]) <= 2.5) return index;
        return from;
    }

    return {
        plan,

        /**
         * Walks the bot along the trail towards `target`, as far as the trail helps.
         * @param {{x:number,y:number,z:number,range?:number}} target
         * @param {object} [options]
         * @param {(text: string) => void} [options.say] - told what the model should hear: a blocked way, a detour
         * @returns {Promise<{followed: boolean, reached?: 'end'|'part', hops?: number, reason?: string,
         *   noDigging?: boolean, rejoins?: object[], pushes?: object[]}>} `followed` is false when nothing was
         *   walked. `noDigging` is true when a way was found blocked by someone's block: the rest of the trip,
         *   ordinary travel included, should dig nothing, or it would tunnel round their wall into what they
         *   built. `rejoins` and `pushes` are there when the trail was left or blocked: what was tried to get
         *   back on it, for a trip's record. Rejects only when the trip was interrupted.
         */
        async follow(target, { say = () => {} } = {}) {
            if (busy) return NOT_FOLLOWED('busy');
            const goal = { range: 0, ...target };
            // Over open ground it can see straight across, the bot just walks there. The nearest spot on the trail that
            // counts as being there may lie behind it.
            if (openWay(legs.position(), goal)) return NOT_FOLLOWED('open ground all the way');
            let noDigging = false;
            // Once a way turns out to be blocked by someone's block, the rest of the trip digs nothing. Said
            // once, with what the player can do about it.
            const someones = what => {
                if (!what.someones || noDigging) return;
                noDigging = true;
                say(what.own ? 'It is my own work, so I won\'t dig past or round it. I go another way.'
                    : 'It is someone\'s, so I won\'t dig past or round it. Ask whoever built it, or go another way.');
            };
            const blockedNear = (from, to, { forMs = null, what = blockerOf(from, to) } = {}) => {
                trail.markBlocked(from.id, to.id, { forMs });
                say(`The way you walked before is blocked near ${spot(to)}: ${what.text}.`);
                someones(what);
            };
            // Before setting off, the route is checked against memory: a link someone has walled up since is
            // marked blocked and the route planned again, rather than found by walking up to the wall.
            const planChecked = () => {
                let trip = plan(legs.position(), goal);
                for (let checks = 0; trip && checks < WALL_CHECKS; checks++) {
                    const walled = walledLink(trip.points);
                    if (walled < 0) break;
                    blockedNear(trip.points[walled], trip.points[walled + 1]);
                    trip = plan(legs.position(), goal);
                }
                return trip;
            };
            // Off the trail, short of the target, the bot may still be near a part of the trail that leads there:
            // the way it came, above a cliff it fell down, or past a link it couldn't walk. A player who has lost
            // the path heads back to it rather than across country; bots that set off straight for a goal four
            // hundred blocks away from a hollow under a mountain spent whole trips there, forty blocks from the
            // way they had come by. So the trail is joined again, from as far as REJOIN_REACH, at the spot that
            // looks quickest to the target counting both the walk over to it and the way on from it, and then
            // followed. Only towards a place the bot has stood at; a few spots are tried, then ordinary travel.
            // What each try at rejoining found, for the caller's record: from where, how many spots on the trail
            // that leads on were in reach, and which were tried with what outcome.
            const rejoins = [];
            const rounded = p => [Math.round(p.x), Math.round(p.y), Math.round(p.z)];
            // And each path tried past a blocked part of the way: from where, to which spot further along, how
            // long a path it was allowed, and how it went.
            const pushes = [];
            const pushPast = async (to, thinkMs, atMost) => {
                const from = rounded(legs.position()), started = now();
                const ok = await legs.pushThrough(to, thinkMs, atMost);
                if (pushes.length < 20) pushes.push({ from, to: rounded(to), atMost: Math.round(atMost), ok, ms: now() - started });
                return ok;
            };
            const rejoin = async () => {
                const ends = endsFor(goal).filter(end => end.arrives);
                if (!ends.length) return false;
                const here = legs.position();
                const straight = dist(here, goal);
                const scored = [];
                for (const [id, seconds] of trail.costsTo(ends.map(end => end.crumb.id))) {
                    const crumb = trail.get(id);
                    const away = dist(here, crumb);
                    if (away < 2 || away > REJOIN_REACH || now() - (rejoinFailedAt.get(id) ?? -Infinity) < REJOIN_AGAIN_MS) continue;
                    // Not a spot in a place the bot's routes pay to enter, from outside it: that is walking in.
                    if (priceAt && climbs(here, [crumb])) continue;
                    // Not a long way round, as for a route that ends short: ordinary travel does better then.
                    if (away + seconds * TRAIL_SPEED > detourLimit * straight) continue;
                    // The path over to the spot is held to the same: what the way on from it leaves of that length.
                    scored.push({ crumb, score: away / OFF_TRAIL_SPEED + seconds, atMost: detourLimit * straight - seconds * TRAIL_SPEED });
                }
                scored.sort((a, b) => a.score - b.score);
                const picked = [];
                for (const candidate of scored) {
                    if (picked.length >= REJOIN_TRIES) break;
                    if (picked.some(other => dist(other.crumb, candidate.crumb) < REJOIN_SPREAD)) continue;
                    picked.push(candidate);
                }
                const note = { from: rounded(here), inReach: scored.length, tried: [] };
                if (rejoins.length < 10) rejoins.push(note);
                for (const { crumb, atMost } of picked) {
                    const started = now();
                    const ok = await legs.pushThrough(crumb, REJOIN_FAR_MS, atMost);
                    note.tried.push({ to: rounded(crumb), ok, ms: now() - started });
                    if (ok) {
                        say(`Back on a way you walked before, near ${spot(crumb)}.`);
                        return true;
                    }
                    if (legs.interrupted()) throw new Error('Travel interrupted');
                    rejoinFailedAt.set(crumb.id, now());
                }
                return false;
            };
            // Walked to its end, a way that arrives has brought the bot there, though a walk may stop up to a block short
            // of the last spot, and so a little further off than such a spot may lie.
            let atEnd = false;
            const arrived = () => atEnd || dist(legs.position(), goal) <= goal.range + arriveWithin;
            busy = true;
            try {
                let result = null, hops = 0, rejoined = 0;
                for (;;) {
                    const trip = planChecked();
                    result = trip ? await walkRoute(trip) : { ...NOT_FOLLOWED('no known way') };
                    hops += result.hops ?? 0;
                    atEnd = Boolean(trip?.arrives) && result.reached === 'end';
                    if (noDigging || arrived() || rejoined >= MAX_REJOINS) break;
                    if (!(await rejoin())) break;
                    rejoined++;
                    hops++;
                }
                const told = { ...(rejoins.length ? { rejoins } : {}), ...(pushes.length ? { pushes } : {}) };
                if (!hops) return { ...result, noDigging, ...told };
                return { ...result, followed: true, reached: arrived() ? 'end' : result.reached ?? 'part', hops, noDigging, ...told };
            } finally { busy = false; }

            async function walkRoute(trip) {
                let points = trip.points;
                let at = -1, hops = 0, rest = 0, detours = 0;
                // Worth a word when it is more than a hop: the bot may set off away from the target.
                if (lengthOf(points) > hopReach) say('Following a way you have walked before.');

                while (at < points.length - 1) {
                    if (legs.interrupted()) throw new Error('Travel interrupted');
                    let moved = false;
                    const { shortCut, order } = candidates(points, at, legs.position(), rest === 0);
                    for (const index of order) {
                        if (index <= at) continue;
                        if (!(await legs.canWalkTo(points[index], thinkFor(points, at, index)))) {
                            // A failed plan costs thinking time, so after one the short cut rests a while.
                            if (index === shortCut) rest = 4;
                            continue;
                        }
                        try {
                            await legs.walkTo(points[index]);
                        } catch (error) {
                            if (legs.interrupted()) throw error;
                            // Stuck part-way. It may have passed some spots before it stuck; carry on
                            // from the last of those, and try a nearer spot.
                            at = passed(points, at, index, legs.position());
                            continue;
                        }
                        at = index;
                        hops++;
                        moved = true;
                        break;
                    }
                    if (moved) { rest = Math.max(0, rest - 1); continue; }
                    // A walk that failed within reach of the last spot has still brought the bot to the end.
                    if (at >= points.length - 1) break;

                    // Not even the next spot can be walked to.
                    if (at < 0) return hops ? { followed: true, reached: 'part', hops, reason: 'left the trail' } : { ...NOT_FOLLOWED('cannot reach the trail') };
                    const from = points[at], next = points[at + 1];
                    // A ledge with no step up near it is no news: the bot only ever came down it. Marked one
                    // way, so it can still jump down there, and nothing is said.
                    if (next.ledge) trail.markBlocked(from.id, next.id, { both: false });
                    else {
                        // The check is quick, and a quick check fails now and then on ground the bot walked: a
                        // search that needed a moment longer. With nothing remembered in the way, it is asked
                        // once more with time to think; and a link that still won't plan is avoided only for a
                        // while, not a day, since nothing known stands there. A day's block, from a single
                        // failed 200 ms check, cut bots off from their own way back for the rest of the trip.
                        const what = blockerOf(from, next);
                        if (what.unseen && await legs.canWalkTo(next, RECHECK_MS)) {
                            try {
                                await legs.walkTo(next);
                                at++;
                                hops++;
                                continue;
                            } catch (error) {
                                if (legs.interrupted()) throw error;
                            }
                        }
                        blockedNear(from, next, { what, forMs: what.unseen ? UNSEEN_BLOCK_MS : null });
                    }
                    // First an ordinary path past the blockage: a fallen block or a shut gap is usually
                    // a step or two to get past, and the rest of the way is still good. It aims for the
                    // farthest spot ahead that is close by, and only then for the very next one, or a
                    // bot that has dug its way round would walk back to the wall's far side to carry on.
                    // Not past someone's block: that path may dig, if not through their wall then round it.
                    const ahead = candidates(points, at, legs.position(), true).shortCut;
                    // How long a path to a spot further along the way may be: see PUSH_SLACK.
                    const pushLimit = index => detourLimit * Math.max(lengthOf(points.slice(at, index + 1)), dist(legs.position(), points[index])) + PUSH_SLACK;
                    let pushed = false;
                    for (const index of noDigging ? [] : new Set([ahead, at + 1])) {
                        if (index <= at) continue;
                        if (await pushPast(points[index], thinkFor(points, at, index), pushLimit(index))) { at = index; hops++; pushed = true; break; }
                        if (legs.interrupted()) throw new Error('Travel interrupted');
                    }
                    // Then a way to the trail further on. A staircase dug up out of a cave that broke into a pond at
                    // the top was plugged behind the bot to stop the water: the plug, with the pond on it, is now
                    // the way down, and the next spots are under it. Digging through would let the pond in, so
                    // that was refused, and the bot left the trail it knew and dug a new shaft straight down,
                    // a hundred blocks, wearing out its pickaxe. A player digs a few steps down beside the plug
                    // and joins the old stair lower down. So the spots a little further along are tried too,
                    // with the thinking time a short dug way needs.
                    const tried = new Set([ahead, at + 1]);
                    for (const step of noDigging || pushed ? [] : REJOIN_AHEAD) {
                        const index = Math.min(at + step, points.length - 1);
                        if (index <= at || tried.has(index)) continue;
                        tried.add(index);
                        if (await pushPast(points[index], REJOIN_MS, pushLimit(index))) {
                            say('Got round the blocked part and back on the way further along.');
                            at = index; hops++; pushed = true; break;
                        }
                        if (legs.interrupted()) throw new Error('Travel interrupted');
                    }
                    if (pushed) continue;
                    // Then another way the bot knows, now that routes avoid this link, and any other link
                    // memory says is walled up the same way.
                    let around = detours < maxDetours ? trail.route(from.id, trip.end.id) : null;
                    for (let checks = 0; around && checks < WALL_CHECKS; checks++) {
                        const walled = walledLink(around.points);
                        if (walled < 0) break;
                        blockedNear(around.points[walled], around.points[walled + 1]);
                        around = trail.route(from.id, trip.end.id);
                    }
                    if (around && around.points.length >= 2) {
                        detours++;
                        say('Going around by another way you know.');
                        points = around.points;
                        at = 0;
                        rest = 0;
                        continue;
                    }
                    return { followed: hops > 0, reached: 'part', hops, reason: 'blocked' };
                }
                return { followed: true, reached: 'end', hops };
            }
        },
    };
}

/** Leaves a search for a path from `from` to `to` only the steps one of at most `atMost` blocks can go by. */
function keepWithin(movements, from, to, atMost) {
    if (!Number.isFinite(atMost)) return;
    const steps = movements.getNeighbors;
    movements.getNeighbors = function (node) {
        return steps.call(this, node).filter(step => dist(from, step) + dist(step, to) <= atMost + WITHIN_SLACK);
    };
}

/**
 * The real legs: the bot's pathfinder.
 * @param {object} bot - the mineflayer bot, with the pathfinder plugin loaded
 * @param {object} [options]
 * @param {number} [options.hopTimeoutMs] - a hop that takes longer than this is given up. It is a last
 *   resort: a hop that is going nowhere is caught much sooner, by the pathfinder saying it is stuck
 * @param {(movements: object) => void} [options.shapeMovements] - shapes the movements of a hop that gets past
 *   a blockage, as the trip in flight may go (on foot only, say)
 */
export function pathfinderLegs(bot, { hopTimeoutMs = 120000, shapeMovements = () => {} } = {}) {
    // A hop never plans a slantwise step past a solid corner, which the bot is too wide to cut: the pinned
    // pathfinder refuses those steps for every Movements object.
    // For following the trail: no digging and no placing. The trail is ground the bot walked, so a
    // hop that needs either means the way has changed, and that should be noticed, not dug through.
    // Doors and gates are still opened; the pathfinder does that by itself.
    // `knownWay` has fair legs price nothing for a dead end on it: that the bot once got no nearer some goal there says
    // nothing about a way it has walked from end to end, and a hop priced at twenty a step is found too late.
    const strict = () => {
        const movements = new pf.Movements(bot);
        movements.knownWay = true;
        movements.canDig = false;
        movements.scafoldingBlocks = [];
        movements.allow1by1towers = false;
        return movements;
    };
    // For getting past a blockage: the same careful settings ordinary travel tries first. Digging and
    // placing are allowed but dear, and glass is left alone.
    const careful = () => {
        const movements = new pf.Movements(bot);
        for (const name of ['glass', 'glass_pane']) {
            const id = bot.registry.blocksByName[name]?.id;
            if (id != null) movements.blocksCantBreak.add(id);
        }
        movements.placeCost = 2;
        movements.digCost = 10;
        movements.knownWay = true;
        // A trip told to only walk, or only dig, or only build gets past it that way.
        shapeMovements(movements);
        return movements;
    };
    const near = (point, within = 1) => new pf.goals.GoalNear(point.x, point.y, point.z, within);
    const nextTick = () => new Promise(resolve => setImmediate(resolve));

    // Thinks in short slices and lets the game run between them, so a hard question never freezes the bot.
    // Resolves to the path found, as a list of spots from the bot's own, or null when there is none.
    async function plan(movements, point, budgetMs) {
        const search = bot.pathfinder.getPathFromTo(movements, bot.entity.position, near(point), { timeout: budgetMs, tickTimeout: 10 });
        for (const { result } of search) {
            if (result.status === 'success') return [bot.entity.position, ...result.path];
            if (result.status !== 'partial') return null;
            if (bot.interrupt_code) return null;
            await nextTick();
        }
        return null;
    }
    const lengthOf = spots => spots.slice(1).reduce((sum, spot, i) => sum + dist(spots[i], spot), 0);

    async function go(movements, point, within) {
        const putBack = keepMovements(bot);
        // The pathfinder says "stuck" when it has stood still for a few seconds, then plans again.
        // Twice in one hop means it is not going to get there, and waiting out the clock helps no one.
        let stuck = 0;
        const onReset = reason => { if (reason === 'stuck' && ++stuck >= 2) bot.pathfinder.setGoal(null); };
        bot.on('path_reset', onReset);
        bot.pathfinder.setMovements(movements);
        try {
            await cancellable(bot, () => bot.pathfinder.goto(near(point, within)), hopTimeoutMs, () => bot.pathfinder.setGoal(null));
        } finally {
            bot.off('path_reset', onReset);
            putBack();
        }
    }

    return {
        position: () => ({ x: bot.entity.position.x, y: bot.entity.position.y, z: bot.entity.position.z }),
        interrupted: () => Boolean(bot.interrupt_code),
        canWalkTo: async (point, budgetMs) => Boolean(await plan(strict(), point, budgetMs)),
        // `within` is how near is near enough, in blocks: 1 unless the caller says otherwise.
        walkTo: (point, within) => go(strict(), point, within),
        // `atMost` is the longest path the walk may take, in blocks: any length when left out.
        async pushThrough(point, budgetMs, atMost = Infinity) {
            const movements = careful();
            // Digging is dear, so a search free to go anywhere looks over all the open land round about before it pays
            // for the few blocks in the way, and runs out of time on ground no path this short comes to.
            keepWithin(movements, bot.entity.position.clone(), point, atMost);
            const path = await plan(movements, point, budgetMs);
            if (!path || lengthOf(path) > atMost) return false;
            try { await go(movements, point); return true; } catch (error) {
                if (bot.interrupt_code) throw error;
                return false;
            }
        },
    };
}
