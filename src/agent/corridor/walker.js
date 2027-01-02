// SPDX-License-Identifier: CC0-1.0
// A long walk made along a corridor: plan on the tile map, walk a short leg, look at how it went, plan again.
//
// A route planned block by block to a goal hundreds of blocks off, over land the bot has only partly seen,
// doesn't finish in time; and a walk made of straight stretches toward the goal has no way to learn from the
// one that failed. At the foot of a mountain it tried the same face again, and from a pocket under it the only
// way on that it knew was straight ahead. A player crossing country keeps a rough picture: this way was a dead
// end, that slope can be walked, the lake lies to the right. So the walk is planned twice. The tile map
// (tiles.js) and the plan over it (field.js) pick the corridor, the line of 16-block tiles that costs least
// from where the bot stands to the goal. The bot then walks one leg along it, LEG tiles on, as an ordinary
// walk planned block by block by fair legs, which ends anywhere as near the goal as that tile (leg_goal.js).
//
// After each leg the corridor is planned again, with what the leg showed:
//   - tiles the bot crossed on foot are walked crossings, cheap from then on, so a trip back keeps to the way
//     out, and a way round found once is found again;
//   - a leg that got the bot no nearer marks the crossing it couldn't make, in that direction, with a cost
//     that depends on why: nothing moved, it walked and got nowhere, or the way led underground. The next
//     plan goes round it when another way is cheaper, and comes back to it when none is;
//   - the corridor chosen last time is a little cheaper than the rest, so the plan changes its mind only for
//     a way that is clearly better, not at every tile that comes into view.
//
// A leg that goes down into a hollow beside its way and stops getting on there is stopped sooner than any
// other, and the bot climbs out: back to where the leg began, or up to any open ground about as high (out_goal.js).
// A hollow is ground well under both where the leg began and the ground the map holds for the tile the leg is
// steered at. Down there every wall hides ground the bot has not seen, which a route takes for a way up, and the
// bot walks to one after another. So nothing else is tried until it is out: the trip keeps the hollow in mind, no
// leg sets out from the bottom, and the climb goes on for as long as it gets higher or digs. The spots the bot went
// through down there are places its routes go round for a while once it is out (fair legs' `shun`), so the next leg
// keeps to the high ground. That goes for a hollow whose floor is under the ground too: the open ground on the way
// down to it is the hollow's own side, not a way out.
//
// The walk ends, and the walk to the goal itself is planned as before, when the goal is near, when a goal
// lies deep in the ground (a player heads for the way in they know), when the bot is underground with no way
// back to the daylight nor up to it, or when leg after leg fails. A bot that finds itself underground on the way goes
// back out and round, as on any long walk (legs/long_walk.js). And it stops, handing the trip back to
// whoever sent the bot with the reason, when something changes on the way that a player would stop and think
// about: hurt, hungry, night, a way much longer than it looked, someone near (hand_back.js).
//
// It runs from travel_guide.js in place of stretches when it is installed (install.js), so it needs no hook
// of its own in skills.js. A leg is itself a goToGoal: a mark on the bot stops it from starting another.
import { fairLegsOf } from '../legs/points.js';
import { onLongWalk, setOnLongWalk, placeOf, deepGoal, wayBack, lastOpen, backToDaylight, daylightWatch, stopWalk, noteEnd } from '../legs/long_walk.js';
import { createSlowDigs } from '../legs/slow_digs.js';
import { createTileMap, tileOf, tileKey, neighborsOf, TILE } from './tiles.js';
import { planField } from './field.js';
import { GoalRegion, HOLLOW } from './leg_goal.js';
import { GoalOut, GoalLookout } from './out_goal.js';
import { reasonsNow, handBackWatch, handBackText } from './hand_back.js';

export const FROM = 96;      // a goal farther than this is walked to along a corridor
export const NEAR = 48;      // and the corridor is left when the goal is this near: the walk plans to the goal itself
export const LEG = 2;        // tiles down the corridor a leg is steered at
const REACH = 5;             // tiles from where a leg began that it may end in
const MOST_LEGS = 240;       // a bound on one walk
const MOST_FAILS = 6;        // legs in a row that got nowhere before the walk gives the corridor up
const GAINED = TILE / 2;     // a leg that brought the way left down by this much got somewhere
const MOVED = 4;             // blocks: a leg that moved the bot less than this went nowhere
const GOT_ON = 2;            // blocks nearer its aim, or higher than it had been, that a leg counts as getting on
const LEG_STILL_MS = 40_000; // a leg that hasn't got on in this long is stopped
const LEG_MOST_MS = 120_000; // and no leg goes on longer than this
const LEG_HOLLOW_MS = 15_000; // a leg down in a hollow that hasn't got on in this long is stopped
const BACK_MOST_MS = 30_000; // how long a walk of the climb out of a hollow may go on without getting higher or digging a block
const OUT_MOST_MS = 300_000; // and how long the climb may take in all, half of it for looking round before it digs
const LOOKOUTS = 6;          // spots a climb out looks up from before it digs rock by hand
const LOOKOUTS_APART = 10;   // and how far apart they are, across
const OUT_TRIES = 3;         // climbs out of one hollow before the walk goes on from the bottom of it
const GLANCE_MS = 1000;      // how often the bot takes in the land far off as it walks
const HOLLOW_ACROSS = 48;    // blocks from where the bot came down that a hollow is taken to reach
const WALKED_OUT = 80;       // and this far off across, the bot is no longer in it, however low it stands
const LOW_APART = 8;         // blocks between the spots of a hollow that are kept, and from where the leg began
const LOW_MOST = 16;         // how many of them are kept
const FELL = 3.5;            // a drop of this many blocks in one fall is a crossing one way only
const SAME_GOAL = 8;         // blocks: a goal this near the last walk's is the same trip
const TRIP_KEPT_MS = 10 * 60_000; // how long a trip's corridor is kept to after its last leg
const LEGS_KEPT = MOST_LEGS;  // the last legs kept, for a trip's record
const GUIDE_UNDOES = 2;      // times the travel guide may walk the bot back to where a leg of the trip set out

// For each bot: its tile map, the trip it is on (the goal and the corridor chosen last), the last legs
// walked, for a trip's record, and the plan its leg is walking by.
const statesOf = new WeakMap();
function stateOf(bot) {
    let state = statesOf.get(bot);
    if (!state) statesOf.set(bot, state = { map: createTileMap(), trip: null, legs: [], last: null, plan: null, handBack: null });
    return state;
}
/** The bot's tile map, made when first asked for. */
export const tileMapOf = bot => stateOf(bot).map;
/** The last legs a bot walked along corridors: { at, from, aim, end, ok, why, ms, planMs, toGo }, for a trip's record. */
export const corridorLegsOf = bot => statesOf.get(bot)?.legs ?? [];
/** The plan a bot's last leg was walked by: { field, from, aim, kept } (field.js), or null; for a replay to draw. */
export const corridorPlanOf = bot => statesOf.get(bot)?.plan ?? null;
/** Why the bot's last long walk handed its trip back, as text for the model, once; null when it didn't. */
export function takeHandBack(bot) {
    const state = statesOf.get(bot);
    const text = state?.handBack ?? null;
    if (state) state.handBack = null;
    return text;
}

const tileHere = bot => tileOf(bot.entity.position.x, bot.entity.position.z);
const same = (a, b) => a.tx === b.tx && a.tz === b.tz;
const beside = (a, b) => Math.max(Math.abs(a.tx - b.tx), Math.abs(a.tz - b.tz)) === 1;

/**
 * Keeps the map's walked crossings up to date as the bot moves: called a few times a second while it walks.
 * A crossing made by falling counts one way only.
 */
function noteStep(bot, state) {
    const position = bot.entity?.position;
    if (!position) return;
    const tile = tileOf(position.x, position.z), last = state.last;
    if (bot.entity.onGround === false && !bot.entity.isInWater) return;
    if (last && !same(last.tile, tile) && beside(last.tile, tile)) {
        state.map.walkedCrossing(last.tile, tile, { fell: last.y - position.y >= FELL });
    }
    state.last = { tile, y: position.y };
}

/** Adds where the bot is, well under the rim of a hollow, to the spots it went through down there. */
function keepLow(low, here, rim) {
    if (rim.y - here.y >= HOLLOW && low.length < LOW_MOST && [rim, ...low].every(spot => spot.distanceTo(here) >= LOW_APART)) low.push(here.clone());
}

/**
 * Walks a bot with fair legs toward a far goal along a corridor, a leg at a time, and returns when the goal is
 * near enough to plan to, or the corridor has stopped getting it nearer. Does nothing for a bot without fair
 * legs, a goal near by or with no place, or a walk that is itself a leg. Rejects only when the trip was
 * interrupted.
 * @param {object} bot
 * @param {object} goal - the pathfinder goal of the whole walk
 * @param {(bot: object, text: string) => void} [log]
 * @param {object} [options]
 * @param {(bot: object, goal: object) => Promise<unknown>} [options.walk] - one leg's walk; goToGoal by default
 * @param {() => Promise<unknown>} [options.between] - run before each leg after the first: the travel guide,
 *   which takes the bot along a way it knows when one has come within reach
 * @param {(bot: object, map: object) => void} [options.survey] - run before each plan: writes what the bot
 *   knows of the land round it into the map
 * @param {(bot: object, map: object) => void} [options.glance] - run every second of a leg: writes the land
 *   the bot sees far off into the map, as it turns and walks
 * @param {(bot: object, each: () => void) => Promise<unknown>} [options.lookRound] - turns the bot to the ways
 *   it hasn't looked lately, calling `each` at every look; run before the first plan and after a leg that failed
 * @param {(bot: object) => Promise<unknown>} [options.lookUp] - turns the bot round, looking level and
 *   then up, for a climb out of a hollow
 * @param {(bot: object) => {health?: number, food?: number, timeOfDay?: number, players?: string[]}} [options.handBack] -
 *   what the bot knows of itself and who is near, as it perceives them; with it, the walk hands the trip back
 *   when that changes for the worse (hand_back.js), and takeHandBack says why
 * @param {(bot: object) => () => void} [options.holdStuck] - says that the bot's stuck recovery is in hand while
 *   it climbs back out of a hollow, so nothing else takes the bot for stuck and moves it off (recovery/install.js's
 *   stuckHolder); returns what gives that up
 * @param {number} [options.watchMs], [options.underMs], [options.stillMs], [options.mostMs], [options.hollowMs],
 *   [options.backMs] - the limits, shorter in tests
 * @returns {Promise<number>} how many legs were walked
 */
export async function walkCorridor(bot, goal, log = () => {}, { walk = null, between = null, survey = null, glance = null, lookRound = null,
    lookUp = null, handBack = null, holdStuck = null, watchMs = undefined, underMs = undefined, stillMs = LEG_STILL_MS, mostMs = LEG_MOST_MS, hollowMs = LEG_HOLLOW_MS, backMs = BACK_MOST_MS } = {}) {
    const legs = fairLegsOf(bot);
    if (onLongWalk(bot) || !legs) return 0;
    const to = placeOf(goal);
    if (!to) return 0;
    const left = () => { const p = bot.entity.position; return Math.hypot(to.x - p.x, to.z - p.z); };
    if (left() <= FROM) return 0;
    if (deepGoal(bot, goal)) { noteEnd(bot, 'deep', left(), 0); return 0; }
    walk ??= async (b, g) => (await import('../library/skills.js')).goToGoal(b, g);

    const state = stateOf(bot), { map } = state;
    // A walk to the goal of the last one, soon after it, is the same trip going on: its corridor is kept to.
    if (!state.trip || Math.hypot(state.trip.to.x - to.x, state.trip.to.z - to.z) > SAME_GOAL || Date.now() - state.trip.at > TRIP_KEPT_MS) {
        state.trip = { to, at: Date.now(), kept: null, first: null, watch: null, setOff: new Set(), undone: 0, hollow: null, cameDown: null, outOf: [], notOut: [] };
    }
    const trip = state.trip, goalTile = tileOf(to.x, to.z);
    state.last = null;
    state.handBack = null;

    let walked = 0, fails = 0, why = null, legOn = null, glanced = 0, look = true, inHollow = false, climb = null;
    const slowDigs = createSlowDigs(bot, () => Date.now());
    // The bot is looked at as it goes: its crossings from tile to tile are noted, the land it sees far off is
    // taken in, a spot in the open joins its trail, a leg that has run underground too long is stopped when
    // there is a spot to go back to, and so is one that has stopped getting on or gone on too long, and a
    // climb back out of a hollow that has taken too long.
    const watch = daylightWatch(bot, legs, {
        watchMs, underMs,
        also: () => {
            noteStep(bot, state);
            const now = Date.now(), here = bot.entity.position;
            slowDigs.look();
            // A climb out of a hollow gets on while it goes higher than it has been, or digs its way (onDug). One walk of it
            // that doesn't is stopped, and the climb goes on with the next; out of time in all, it is over.
            if (climb && here.y >= climb.highest + 1) Object.assign(climb, { highest: here.y, until: now + backMs });
            if (climb && now >= Math.min(climb.until, climb.end)) {
                const { goal } = climb;
                climb.until = Infinity;
                if (now >= climb.end) climb = null;
                stopWalk(bot, goal);
            }
            // Where the climb takes the bot down there is the hollow as well: a way it walked to a wall and no further
            // is no way to come back by.
            if (climb && trip.hollow) keepLow(trip.hollow.low, here, trip.hollow.rim);
            if (!legOn) return;
            if (glance && now - glanced >= GLANCE_MS) { glanced = now; glance(bot, map); legOn.goal.fresh(); }
            // A leg is getting on while the bot keeps coming nearer its aim than it has been, or keeps
            // climbing higher than it has been: one going back and forth at the foot of a face, or down
            // into a hollow beside its way, does neither. It is down in a hollow while it is well under both
            // where the leg began and the ground of the tile it is steered at: low ground that its way leads
            // down to, a valley floor, is no hollow. The spots it goes through down there are kept, a few
            // blocks apart and none beside where the leg began.
            const down = legOn.rim.y - here.y >= HOLLOW && legOn.aimGround !== null && legOn.aimGround - here.y >= HOLLOW;
            if (!down) legOn.downSince = null;
            else legOn.downSince ??= now;
            if (down) keepLow(legOn.low, here, legOn.rim);
            const near = legOn.goal.across({ x: Math.floor(here.x), z: Math.floor(here.z) });
            if (near <= legOn.nearest - GOT_ON || here.y >= legOn.highest + GOT_ON) {
                legOn.nearest = Math.min(legOn.nearest, near);
                legOn.highest = Math.max(legOn.highest, here.y);
                legOn.markAt = now;
            }
            // A hollow is given as long from when the bot went down into it as from when it last got on.
            // The seconds a block takes by hand don't count against either.
            const still = now - slowDigs.soFar(), hollow = down && still - Math.max(legOn.markAt, legOn.downSince) >= hollowMs;
            if (hollow || still - legOn.markAt >= stillMs || now - legOn.began >= mostMs) {
                const { goal } = legOn;
                inHollow = hollow;
                legOn = null;
                stopWalk(bot, goal);
            }
        },
    });
    const onDug = () => {
        const took = slowDigs.dug();
        if (climb) climb.until = Date.now() + backMs;
        if (legOn) legOn.markAt += took;
        if (legOn?.downSince) legOn.downSince += took;
    };
    bot.on?.('diggingCompleted', onDug);
    // The hollow the bot is down in, for as long as it is well under where it came down from. It is the trip's, not
    // the leg's: a leg that sets out from the bottom would take the bottom for where it began, and the bot would
    // walk its rounds down there. As high as that but still in under the ground, the bot is in the hollow's cave, away
    // from where it came down: not out. Low ground farther off than a hollow reaches is another place: it walked out.
    const downIn = () => {
        const { rim } = trip.hollow ?? {}, here = bot.entity.position;
        if (!rim) return null;
        const up = rim.y - here.y < HOLLOW && (!legs.underground?.() || rim.distanceTo(here) <= LOW_APART);
        if (up || Math.hypot(rim.x - here.x, rim.z - here.z) > WALKED_OUT) trip.hollow = null;
        return trip.hollow;
    };
    const wentDown = (rim, low = []) => {
        if (trip.notOut.some(spot => spot.distanceTo(rim) <= LOW_APART)) return;
        trip.hollow ??= { rim: rim.clone(), low: [], tries: 0 };
        trip.hollow.low.push(...low);
    };
    /** One walk of a climb out, unless the climb has been stopped. Whether the bot got where it was sent. */
    const climbTo = async goal => {
        if (!climb) return false;
        Object.assign(climb, { goal, highest: bot.entity.position.y, until: Date.now() + backMs });
        try {
            await walk(bot, goal);
            return true;
        } catch (error) {
            if (bot.interrupt_code) throw error;
            return false;
        }
    };
    /**
     * Climbs out of the hollow the bot is down in, back to where it came down from or up to other open ground as
     * high. The spots it went through down there are shunned once it is out, so the climb itself pays nothing for
     * them. Not when it isn't out: those spots are the way it came down, and may be the one way up it knows.
     */
    const climbOut = async hollow => {
        look = true;
        log(bot, 'This way leads down into a hollow with no way on. Going back up to find another.');
        const now = Date.now();
        climb = { highest: bot.entity.position.y, until: now + backMs, end: now + OUT_MOST_MS, goal: null };
        // The climb is the walk's own way out of being stuck, and the bot has stood at the bottom a while by then:
        // the unstuck reflex, which steps a bot off after 20 s still, would stop it.
        const release = holdStuck?.(bot) ?? (() => {});
        try {
            const out = options => new GoalOut(hollow.rim, HOLLOW - 1, (x, y, z) => legs.roofOver(x, y, z), options);
            // The way out is up, and the way the bot faces as it walks shows it the floor: so it looks up, from here
            // and then from other spots down there, and takes a way on foot as soon as it sees one. Only with none
            // does it dig its way.
            const looked = [], floor = bot.entity.position.y;
            const lookout = apart => new GoalLookout(looked, apart, floor);
            while (lookUp && climb && looked.length < LOOKOUTS && Date.now() < climb.end - OUT_MOST_MS / 2) {
                climb.until = Date.now() + backMs;
                looked.push(bot.entity.position.clone());
                await lookUp(bot);
                await climbTo(out({ onFoot: true }));
                if (!downIn()) break;
                // The next spot well away from the others, or half as far where it knows of none so far off.
                if (!(await climbTo(lookout(LOOKOUTS_APART))) && !(await climbTo(lookout(LOOKOUTS_APART / 2)))) break;
            }
            if (downIn()) await climbTo(out());
        } catch (error) {
            if (bot.interrupt_code) noteEnd(bot, 'interrupted', left(), walked);
            throw error;
        } finally {
            release();
            climb = null;
            if (!downIn()) {
                for (const spot of hollow.low) legs.shun?.(spot.x, spot.y, spot.z);
                trip.outOf.push(hollow.rim);
            }
        }
        noteEnd(bot, downIn() ? 'stillDown' : 'climbedBack', left(), walked);
        if (downIn() && ++hollow.tries >= OUT_TRIES) {
            trip.notOut.push(hollow.rim);
            trip.hollow = null;
        }
        state.last = null;
    };
    setOnLongWalk(bot, true);
    try {
        while (walked < MOST_LEGS && left() > NEAR && fails < MOST_FAILS) {
            if (bot.interrupt_code) { noteEnd(bot, 'interrupted', left(), walked); throw new Error('Travel interrupted'); }
            watch.look();
            if (downIn()) {
                await climbOut(trip.hollow);
                continue;
            }
            if (legs.underground?.()) {
                // Where the bot last stood in the open: taken before the walk back, which shortens that trail.
                const mouth = lastOpen(bot);
                let back = null;
                try {
                    back = await backToDaylight(bot, legs, walk, log);
                } catch (error) {
                    noteEnd(bot, 'interrupted', left(), walked);
                    throw error;
                }
                // The tile the bot turned in is marked too, from every side: a way into it leads underground.
                if (back) {
                    const turned = tileOf(back.turned.x, back.turned.z);
                    for (const tile of neighborsOf(turned.tx, turned.tz)) map.mark(tile, turned, 'underground');
                }
                if (!back?.out) {
                    // No way back out on foot, or none left to try: up and out, when the daylight is well above.
                    if (mouth && mouth.y - bot.entity.position.y >= HOLLOW) wentDown(mouth, [bot.entity.position.clone()]);
                    if (downIn()) continue;
                    why = 'underground';
                    break;
                }
                noteEnd(bot, 'wentBack', left(), walked);
                watch.inTheOpen();
                state.last = null;
                continue;
            }
            // The way the bot knows is looked for again between legs, not only when the walk began: a trip back
            // whose trail broke where it fell down a cliff passes near the part that leads home only later.
            // But not by a guide that keeps undoing the corridor: a trail that ends short of something the corridor
            // goes round leads the bot back to that end, nearer the goal as the crow flies, and the next leg sets
            // out round again from there. Once the guide has walked the bot back to where a leg of the trip set
            // out a second time, the rest of the trip is left to the corridor.
            if (walked && between && trip.undone < GUIDE_UNDOES) {
                const before = tileHere(bot);
                await between();
                state.last = null;
                if (left() <= NEAR) { why = 'near'; break; }
                const after = tileHere(bot);
                if ((after.tx !== before.tx || after.tz !== before.tz) && trip.setOff.has(tileKey(after.tx, after.tz))
                    && ++trip.undone >= GUIDE_UNDOES) {
                    log(bot, 'The way I walked before keeps leading back here; going round instead.');
                }
            }
            // A way is chosen as a person chooses one: having looked round. The land far off is taken in the
            // way the bot faces, so a plan made facing the goal knows the face ahead and nothing of the open
            // land to either side of it. Setting out, and where a leg has just failed, the bot turns round
            // first, and what each look shows goes into the map.
            if (look && lookRound) {
                const see = () => glance?.(bot, map);
                try {
                    see();
                    await lookRound(bot, see);
                } catch (error) {
                    if (bot.interrupt_code) { noteEnd(bot, 'interrupted', left(), walked); throw error; }
                }
            }
            look = false;
            const planning = Date.now();
            survey?.(bot, map);
            const from = tileHere(bot);
            trip.setOff.add(tileKey(from.tx, from.tz));
            const field = planField(map, from, goalTile, { kept: trip.kept });
            const corridor = field.corridor(from, LEG + 1);
            if (corridor.length < 2) { why = 'near'; break; }
            // The trip is handed back when something has changed for the worse since it began. What the rest
            // of the way costs is weighed against the share of the first plan that is left.
            const toGo = field.toGo(from);
            trip.first ??= { toGo, left: left() };
            if (handBack) {
                const planned = trip.first.left > 0 ? trip.first.toGo * left() / trip.first.left : null;
                const now = reasonsNow({ ...handBack(bot), left: left(), toGo, planned });
                const reason = trip.watch ? trip.watch.check(now) : null;
                trip.watch ??= handBackWatch(now);
                if (reason) {
                    why = 'handBack';
                    state.handBack = handBackText(reason, left());
                    log(bot, state.handBack);
                    break;
                }
            }
            const aim = corridor[corridor.length - 1], within = field.toGo(aim);
            const accepts = tile => field.toGo(tile) <= within && Math.max(Math.abs(tile.tx - from.tx), Math.abs(tile.tz - from.tz)) <= REACH;
            state.plan = { field, from, aim, kept: trip.kept };
            trip.kept = field.crossings(field.corridor(from));
            trip.at = Date.now();

            const began = Date.now(), start = bot.entity.position.clone(), planMs = began - planning;
            walked++;
            // Where the map can only guess at a tile's ground, a leg may end at any height: the guess may be wrong. Not
            // beside a hollow the bot has climbed out of. There the low ground is known for what it is, and a leg that
            // could end on it would lead straight back down.
            const byHollow = tile => trip.outOf.some(rim => Math.hypot((tile.tx + 0.5) * TILE - rim.x, (tile.tz + 0.5) * TILE - rim.z) <= HOLLOW_ACROSS);
            // A leg interrupted down in a hollow (a reflex took the bot, or whoever sent it called it off for a moment)
            // is followed by one that sets out from there. Where the bot is down from is then where that first one began.
            const rim = trip.cameDown && trip.cameDown.y - start.y >= HOLLOW && Math.hypot(trip.cameDown.x - start.x, trip.cameDown.z - start.z) <= HOLLOW_ACROSS
                ? trip.cameDown : start;
            trip.cameDown = null;
            const region = new GoalRegion(aim, accepts, (tile, guessed) => map.groundOf(tile.tx, tile.tz, { guessed: guessed || byHollow(tile) }), { began: rim.y });
            const low = [];
            const leg = legOn = { began, goal: region, markAt: began, nearest: region.across({ x: Math.floor(start.x), z: Math.floor(start.z) }), highest: start.y, rim, low,
                aimGround: map.groundOf(aim.tx, aim.tz, { guessed: true }), downSince: null, inTheOpen: !legs.underground?.() };
            inHollow = false;
            let noWayOn = false;    // the leg ended by itself, with no way on that it could find or walk
            watch.walking(true, region);
            try {
                await walk(bot, region);
            } catch (error) {
                if (bot.interrupt_code) {
                    if (leg.downSince !== null) trip.cameDown = rim;
                    noteEnd(bot, 'interrupted', left(), walked);
                    throw error;
                }
                // A leg that couldn't be walked all the way is judged, as any, by where it left the bot.
                noWayOn = legOn === leg;
            } finally {
                legOn = null;
                watch.walking(false);
            }
            watch.look();

            const here = bot.entity.position;
            const at = tileHere(bot), ended = region.isEnd({ x: Math.floor(here.x), y: Math.floor(here.y), z: Math.floor(here.z) });
            // A tile whose ground the map only guesses at takes a leg at any height. A leg that began in the open and
            // ends well under that guess and under where it began, with a roof overhead, has gone down into a cave
            // there, and is not on the tile.
            const under = leg.downSince !== null && (Boolean(legs.underground?.()) || legs.roofOver?.(Math.floor(here.x), Math.floor(here.y), Math.floor(here.z)) === true);
            const ok = ended && !(under && leg.inTheOpen);
            // A leg that ends well under both where it began and the ground it was steered at is down in a hollow
            // when it found no way on from there, and when it was stopped under the ground (the daylight watch stops
            // one there sooner than the hollow rule): the open ground on its way down was the hollow's own side, and
            // gone back out along that the bot is still in it.
            inHollow ||= !ok && (under || (leg.downSince !== null && noWayOn));
            let failed = null;
            // One stopped underground is no sign that the corridor is wrong: the bot goes back and round. One
            // stopped in a hollow is: the way led down into it.
            if (!ok && (inHollow || !(legs.underground?.() && wayBack(bot, Date.now())))) {
                const gained = field.toGo(from) - field.toGo(at);
                if (gained < GAINED || inHollow) {
                    failed = bot.entity.position.distanceTo(start) < MOVED ? 'noWay' : 'stalled';
                    // Every way on from here that the plan would take is marked: the leg was free to end in
                    // any tile nearer the goal, and reached none of them. So the next plan leaves this tile
                    // another way, and doesn't send the bot at the same ground by the tile beside it.
                    // Out of a hollow the bot sets out again from where it went down, so the ways on from there that
                    // led into it are marked too.
                    for (const set of inHollow && !same(from, at) ? [at, from] : [at]) {
                        for (const tile of neighborsOf(set.tx, set.tz)) if (field.toGo(tile) < field.toGo(set)) map.mark(set, tile, failed);
                    }
                }
            }
            fails = failed ? fails + 1 : ok ? 0 : fails;
            look = Boolean(failed);
            state.legs.push({ at: began, from: [from.tx, from.tz], aim: [aim.tx, aim.tz], end: [at.tx, at.tz], ok, why: failed,
                ms: Date.now() - began, planMs, toGo: Math.round(field.toGo(at)) });
            if (state.legs.length > LEGS_KEPT) state.legs.shift();
            // A leg stopped down in a hollow is walked back: the bot climbs out before anything else, and looks
            // round before the next plan.
            if (inHollow && !ok) {
                wentDown(rim, low.length ? low : [bot.entity.position.clone()]);
                if (downIn()) await climbOut(trip.hollow);
            }
        }
        why ??= left() <= NEAR ? 'near' : fails >= MOST_FAILS ? 'stale' : 'most';
        noteEnd(bot, why, left(), walked);
        if (walked && why !== 'handBack') log(bot, `Walked ${walked} legs toward the goal; ${Math.round(left())} blocks left.`);
        return walked;
    } finally {
        watch.stop();
        bot.off?.('diggingCompleted', onDug);
        setOnLongWalk(bot, false);
    }
}
