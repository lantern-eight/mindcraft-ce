// SPDX-License-Identifier: CC0-1.0
// A long walk is made a stretch at a time, as a player crosses country: toward a point on the way, then the
// next, planning each over what they have seen by then.
//
// With fair legs, a route is planned over what the bot has seen, and a search for a goal hundreds of blocks off,
// over a mountain it has seen the foot of, didn't finish in the pathfinder's time: the walk followed the best
// part-route the search had found so far, which ended wherever the search had got nearest the goal. At the foot
// of a mountain that was a hollow under its face, and bots spent whole trips there, searching again from it
// each time. A player doesn't plan three hundred blocks over a mountain in one go: they head for a point that
// way, see the land as they go, and pick the next. So when the goal is more than STRETCH_FROM blocks off, the
// bot first walks stretches of STRETCH blocks toward it, each an ordinary walk that ends anywhere STRETCH blocks
// nearer the goal than it set out from, at whatever height that turns out to be. A stretch search is small
// enough to finish. A stretch was once a walk to a point on the straight line to the goal, give or take a few
// blocks; when that point was on a mountain's face, the bot spent whole trips going round under it, up onto the
// slope above and back down, to stand on that one spot. A player heads that way, and any spot that much nearer
// will do: the walk round the face that gets them on is as good as the line. When the
// goal is near enough, or two stretches in a row get it no nearer, the walk is planned to the goal itself as
// before, from wherever the stretches left it. Not underground, though: there a straight line to a point is a
// tunnel through rock, and a player in a cave follows the cave. Bots coming back through a cave system dug
// straight lines toward each stretch's end, wore out their pickaxe and stood in the rock for the rest of the
// trip. While fair legs take the bot to be underground, the walk is planned to the goal itself. Nor toward a goal
// deep in the ground, well under sea level and well below the bot: a player going back down to a deep cave
// heads for the way in they know, not for the spot over it. Stretches took bots coming back from a deep cave
// away from the shaft they had climbed, to the ground right over the cave, where they dug straight down into
// its roof and fell forty blocks.
//
// A walk across country that finds itself underground has taken a wrong turn: into the mouth of a cave that lay
// toward the goal, whose unseen inside was open ground for all the bot knew. Planned to a far goal from in there,
// the walk ends at the cave wall nearest the goal, and stays. A player who walks into a cave on the way to a
// place across the hills turns round. So the bot keeps a trail of the spots it stood in the open while
// stretching, and when it is underground (between stretches, or for UNDER_MS in the middle of one, which is
// stopped) it walks back to a spot on that trail BACK_OFF blocks out, has its legs go round the place for a while
// (shun), and stretches on from there. It goes back from one place BACK_OUTS times; after that, or with no such
// spot within BACK_REACH (a walk that began in a cave has none), the walk is planned to the goal from where it is.
//
// It runs from travel_guide.js, after any known way has been followed and before goToGoal plans, so it needs no
// hook of its own in skills.js. A stretch is itself a goToGoal: a mark on the bot stops it from stretching again.
import pf from 'mineflayer-pathfinder';
import { fairLegsOf } from './fair_legs.js';

export const STRETCH_FROM = 96;
export const STRETCH = 64;
const GAINS = 16;            // how much nearer a stretch must bring the bot to count as headway
const MAX_STRETCHES = 40;    // a bound: 2500 blocks of stretches
const DEEP_GOAL_Y = 40;      // a goal under this height (sea level is 63) is deep in the ground...
const DEEP_BELOW = 24;       // ...when it is also this far below the bot

const UNDER_MS = 3000;       // how long a stretch may go on underground before it is stopped
const BACK_OFF = 16;         // how far out from where it turned round the spot the bot goes back to is
const BACK_CLEAR = 10;       // how far that spot is from the way in, at least: clear of what the legs go round
const BACK_REACH = 48;       // the farthest that spot may be
const BACK_OUTS = 2;         // times it goes back from one place
const SAME_PLACE = 16;       // blocks: how near two ways in are to count as the one place
const BACKS_KEPT_MS = 600_000; // how long a place it went back from is remembered
const OPEN_STEP = 2;         // blocks between two spots of the trail
const OPEN_MAX = 48;         // spots kept
const WATCH_MS = 500;        // how often the bot is looked at while it stretches

const STRETCHING = Symbol('stretching');

// For each bot: `trail`, the spots it stood in the open while stretching, oldest first, and `backs`, the places
// it went back out of: the last spot in the open before each (`mouth`), and when.
const openOf = new WeakMap();
const openState = bot => {
    let state = openOf.get(bot);
    if (!state) openOf.set(bot, state = { trail: [], backs: [] });
    return state;
};

/** Adds where the bot stands, in the open, to its trail, when it has moved on from the last spot. */
function noteOpen(bot) {
    const here = bot.entity?.position;
    if (!here || bot.entity.onGround === false) return;
    const { trail } = openState(bot);
    const last = trail[trail.length - 1];
    if (last && last.distanceTo(here) < OPEN_STEP) return;
    // A move too long to be a walk (a teleport, a trip made some other way): the old trail leads nowhere near.
    if (last && last.distanceTo(here) > BACK_REACH) trail.length = 0;
    trail.push(here.clone());
    if (trail.length > OPEN_MAX) trail.shift();
}

/** The spot in the open the bot would go back to from where it is: null with none in reach, or none left to try. */
function wayBack(bot, now) {
    const state = openState(bot), here = bot.entity.position;
    const mouth = state.trail[state.trail.length - 1];
    if (!mouth) return null;
    state.backs = state.backs.filter(back => now - back.at < BACKS_KEPT_MS);
    if (state.backs.filter(back => back.mouth.distanceTo(mouth) <= SAME_PLACE).length >= BACK_OUTS) return null;
    let spot = state.trail[0];
    for (let i = state.trail.length - 1; i >= 0; i--) {
        const at = state.trail[i];
        if (at.distanceTo(here) >= BACK_OFF && at.distanceTo(mouth) >= BACK_CLEAR) { spot = at; break; }
    }
    return spot && spot.distanceTo(here) <= BACK_REACH ? spot : null;
}

/**
 * Walks an underground bot back to a spot on its trail in the open, and has its legs go round where it turned
 * and where it went under. False when there is no such spot, or the bot is still underground after the walk.
 */
async function backToDaylight(bot, legs, walk, log) {
    const spot = wayBack(bot, Date.now());
    if (!spot) return false;
    const state = openState(bot), turned = bot.entity.position.clone(), mouth = state.trail[state.trail.length - 1];
    state.backs.push({ mouth, at: Date.now() });
    state.trail.length = state.trail.indexOf(spot) + 1;
    log(bot, 'This way leads underground. Going back out to the daylight to find another.');
    try {
        await walk(bot, new pf.goals.GoalNear(Math.floor(spot.x), Math.floor(spot.y), Math.floor(spot.z), 2));
    } catch (error) {
        if (bot.interrupt_code) throw error;
        // A walk back that fell short is judged by where it left the bot.
    } finally {
        for (const at of [turned, mouth]) legs.shun?.(at.x, at.y, at.z);
    }
    return !legs.underground?.();
}

// Why each stretching of a bot's walks ended, the last few. When stretching ends, the walk is planned to the goal
// itself, and a trip that went wrong after that is told apart from one that went wrong during the stretches by
// this record. The bot's own words about it are no help there: they are lost when the action is cancelled, as
// it often is in exactly those trips. Read by the live trips' meter.
const endsOf = new WeakMap();
const MAX_ENDS = 20;
/** The last few ends of stretching: { at (ms), why, left (blocks), walked (stretches) }. */
export const stretchEndsOf = bot => endsOf.get(bot) ?? [];
function noteEnd(bot, why, left, walked) {
    let ends = endsOf.get(bot);
    if (!ends) endsOf.set(bot, ends = []);
    ends.push({ at: Date.now(), why, left: Math.round(left), walked });
    if (ends.length > MAX_ENDS) ends.shift();
}

/** Where a goal is on the map, for the goals a walk to a place uses; null for one that moves or has no place. */
function placeOf(goal) {
    if (!goal || goal.entity || typeof goal.x !== 'number' || typeof goal.z !== 'number') return null;
    return { x: goal.x, z: goal.z };
}

/**
 * Walks a bot with fair legs toward a far goal a stretch at a time, and returns when the goal is near enough
 * to plan to, or stretching has stopped getting it nearer. Does nothing for a bot without fair legs, a goal
 * near by or with no place, or a walk that is itself a stretch. Rejects only when the trip was interrupted.
 * @param {object} bot
 * @param {object} goal - the pathfinder goal of the whole walk
 * @param {(bot: object, text: string) => void} [log]
 * @param {object} [options]
 * @param {(bot: object, goal: object) => Promise<unknown>} [options.walk] - one stretch's walk; goToGoal by default
 * @param {() => Promise<unknown>} [options.between] - run before each stretch after the first: the travel guide,
 *   which takes the bot along a way it knows when one has come within reach
 * @param {number} [options.watchMs] - how often the bot is looked at while it stretches
 * @param {number} [options.underMs] - how long a stretch may go on underground before it is stopped
 * @returns {Promise<number>} how many stretches were walked
 */
export async function walkInStretches(bot, goal, log = () => {}, { walk = null, between = null, watchMs = WATCH_MS, underMs = UNDER_MS } = {}) {
    const legs = fairLegsOf(bot);
    if (bot[STRETCHING] || !legs) return 0;
    const to = placeOf(goal);
    if (!to) return 0;
    const left = () => { const p = bot.entity.position; return Math.hypot(to.x - p.x, to.z - p.z); };
    if (left() <= STRETCH_FROM) return 0;
    const deep = () => typeof goal.y === 'number' && goal.y < DEEP_GOAL_Y && bot.entity.position.y - goal.y > DEEP_BELOW;
    if (deep()) { noteEnd(bot, 'deep', left(), 0); return 0; }
    walk ??= async (b, g) => (await import('../library/skills.js')).goToGoal(b, g);
    let walked = 0, stale = 0, why = null;
    // The bot is looked at as it goes: a spot in the open joins its trail, and a stretch that has run underground
    // for UNDER_MS is stopped when there is a spot to go back to. The stop takes the pathfinder's goal away, which
    // ends the stretch's walk as a goal changed under it does.
    let stretchOn = false, underSince = 0;
    const look = () => {
        if (!legs.underground?.()) { underSince = 0; noteOpen(bot); return; }
        underSince ||= Date.now();
        if (stretchOn && Date.now() - underSince >= underMs && wayBack(bot, Date.now())) {
            stretchOn = false;
            bot.pathfinder?.setGoal(null);
        }
    };
    const watch = setInterval(look, watchMs);
    watch.unref?.();
    bot[STRETCHING] = true;
    try {
        while (walked < MAX_STRETCHES && left() > STRETCH_FROM && stale < 2) {
            if (bot.interrupt_code) { noteEnd(bot, 'interrupted', left(), walked); throw new Error('Travel interrupted'); }
            look();
            if (legs.underground?.()) {
                let out = false;
                try {
                    out = await backToDaylight(bot, legs, walk, log);
                } catch (error) {
                    noteEnd(bot, 'interrupted', left(), walked);
                    throw error;
                }
                if (!out) { why = 'underground'; break; }
                noteEnd(bot, 'wentBack', left(), walked);
                underSince = 0;
                continue;
            }
            // The way the bot knows is looked for again between stretches, not only when the walk began: a trip
            // back whose trail broke where it fell down a cliff sets off across country, and passes near the
            // part of its trail that leads home only later.
            if (walked && between) {
                await between();
                if (left() <= STRETCH_FROM) { why = 'near'; break; }
            }
            const before = left();
            walked++;
            stretchOn = true;
            try {
                // Within this much of the goal, across: STRETCH blocks nearer than now. The pathfinder's guess for
                // the way left is the distance to the goal itself, more than the way to the circle by the same
                // amount from every cell, so the search goes just as it would toward a spot on the circle.
                await walk(bot, new pf.goals.GoalNearXZ(to.x, to.z, before - STRETCH));
            } catch (error) {
                if (bot.interrupt_code) { noteEnd(bot, 'interrupted', left(), walked); throw error; }
                // A stretch that couldn't be walked all the way is judged, as any, by how far it got.
            } finally {
                stretchOn = false;
            }
            // One stopped underground is no sign that stretching has stopped getting anywhere: the bot goes back
            // and round.
            if (legs.underground?.() && wayBack(bot, Date.now())) continue;
            stale = before - left() >= GAINS ? 0 : stale + 1;
        }
        why ??= left() <= STRETCH_FROM ? 'near' : stale >= 2 ? 'stale' : 'most';
        noteEnd(bot, why, left(), walked);
        if (walked) log(bot, `Walked ${walked} stretches toward the goal; ${Math.round(left())} blocks left.`);
        return walked;
    } finally {
        clearInterval(watch);
        delete bot[STRETCHING];
    }
}
