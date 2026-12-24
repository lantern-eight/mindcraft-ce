// SPDX-License-Identifier: CC0-1.0
// What every way of making a long walk shares: which goals have a place on the map, which lie deep in the ground,
// the trail of spots in the open a walk goes back out along when it finds itself underground, and the record of
// why each long walk ended.
//
// A walk across country that finds itself underground has taken a wrong turn: into the mouth of a cave that lay
// toward the goal, whose unseen inside was open ground for all the bot knew. Planned to a far goal from in there,
// the walk ends at the cave wall nearest the goal, and stays. A player who walks into a cave on the way to a
// place across the hills turns round. So the bot keeps a trail of the spots it stood in the open on a long walk,
// and when it is underground (between two parts of the walk, or for `underMs` in the middle of one, which is
// stopped) it walks back to a spot on that trail BACK_OFF blocks out, has its legs go round the place for a while
// (shun), and goes on from there. It goes back from one place BACK_OUTS times; after that, or with no such spot
// within BACK_REACH (a walk that began in a cave has none), the walk is planned to the goal from where it is.
import pf from 'mineflayer-pathfinder';

const DEEP_GOAL_Y = 40;      // a goal under this height (sea level is 63) is deep in the ground...
const DEEP_BELOW = 24;       // ...when it is also this far below the bot

const UNDER_MS = 3000;       // how long a part of a walk may go on underground before it is stopped
const BACK_OFF = 16;         // how far out from where it turned round the spot the bot goes back to is
const BACK_CLEAR = 10;       // how far that spot is from the way in, at least: clear of what the legs go round
const BACK_REACH = 48;       // the farthest that spot may be
const BACK_OUTS = 2;         // times it goes back from one place
const SAME_PLACE = 16;       // blocks: how near two ways in are to count as the one place
const BACKS_KEPT_MS = 600_000; // how long a place it went back from is remembered
const OPEN_STEP = 2;         // blocks between two spots of the trail
const OPEN_MAX = 48;         // spots kept
const WATCH_MS = 500;        // how often the bot is looked at while it walks

const walking = new WeakSet(); // the bots on a long walk now

/** Whether the bot is on a long walk now: a part of one is itself a walk, and must not start another. */
export const onLongWalk = bot => walking.has(bot);
/** Marks the bot as on a long walk, or no longer on one. */
export function setOnLongWalk(bot, on) {
    if (on) walking.add(bot);
    else walking.delete(bot);
}

/** Where a goal is on the map, for the goals a walk to a place uses; null for one that moves or has no place. */
export function placeOf(goal) {
    if (!goal || goal.entity || typeof goal.x !== 'number' || typeof goal.z !== 'number') return null;
    return { x: goal.x, z: goal.z };
}

/**
 * Whether a goal is deep in the ground, well under sea level and well below the bot: a player going back down
 * to a deep cave heads for the way in they know, not for the spot over it.
 */
export function deepGoal(bot, goal) {
    return typeof goal.y === 'number' && goal.y < DEEP_GOAL_Y && bot.entity.position.y - goal.y > DEEP_BELOW;
}

// For each bot: `trail`, the spots it stood in the open on its long walks, oldest first, and `backs`, the places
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

/** The last spot in the open the bot stood on during its long walks, or null when it has stood on none. */
export const lastOpen = bot => openState(bot).trail.at(-1) ?? null;

/** The spot in the open the bot would go back to from where it is: null with none in reach, or none left to try. */
export function wayBack(bot, now) {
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
 * and where it went under. Resolves to where it turned and the last spot in the open before it (`mouth`), with
 * `out` true when the bot is in the open after the walk; null when there is no spot to go back to.
 * @returns {Promise<{out: boolean, turned: object, mouth: object}|null>}
 */
export async function backToDaylight(bot, legs, walk, log) {
    const spot = wayBack(bot, Date.now());
    if (!spot) return null;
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
    return { out: !legs.underground?.(), turned, mouth };
}

// The goals of parts of walks that were stopped. Taking the pathfinder's goal away ends a walk to it, as a goal changed
// under it does, but not for good: a walk that fails while the bot is in the water swims for the shore and sets out
// for the same goal again, and one that is looking round when it is stopped has no goal just then to take away. So
// a part that was stopped stays stopped: its goal is taken away again whenever it is back (keepStopped).
const stoppedGoals = new WeakSet();
/** Stops the walk to a goal, for good. */
export function stopWalk(bot, goal) {
    if (goal) stoppedGoals.add(goal);
    bot.pathfinder?.setGoal(null);
}
/** Stops the walk under way again if it is one that was stopped. */
function keepStopped(bot) {
    const goal = bot.pathfinder?.goal;
    if (goal && stoppedGoals.has(goal)) bot.pathfinder.setGoal(null);
}

/**
 * Looks at the bot as it makes a long walk: a spot in the open joins its trail, and a part of the walk that has
 * run underground for `underMs` is stopped when there is a spot to go back to. The stop takes the pathfinder's
 * goal away, which ends that part's walk as a goal changed under it does.
 * @param {object} bot
 * @param {object} legs - the bot's fair legs
 * @param {object} [options]
 * @param {number} [options.watchMs] - how often the bot is looked at
 * @param {number} [options.underMs] - how long a part may go on underground before it is stopped
 * @param {() => void} [options.also] - run at every look, for what else a walk keeps track of
 * @returns {{look: () => void, walking: (on: boolean, goal?: object) => void, inTheOpen: () => void, stop: () => void}}
 */
export function daylightWatch(bot, legs, { watchMs = WATCH_MS, underMs = UNDER_MS, also = null } = {}) {
    let partOn = false, partGoal = null, underSince = 0;
    const look = () => {
        keepStopped(bot);
        also?.();
        if (!legs.underground?.()) { underSince = 0; noteOpen(bot); return; }
        underSince ||= Date.now();
        if (partOn && Date.now() - underSince >= underMs && wayBack(bot, Date.now())) {
            partOn = false;
            stopWalk(bot, partGoal);
        }
    };
    const timer = setInterval(look, watchMs);
    timer.unref?.();
    return {
        look,
        /** Says whether a part of the walk is being walked now, and to which goal: only then is it stopped for running underground. */
        walking(on, goal = null) { partOn = on; partGoal = goal; },
        /** The bot is back in the open: the time it spent underground starts again from nothing. */
        inTheOpen() { underSince = 0; },
        stop() { clearInterval(timer); },
    };
}

// Why each long walk of a bot ended, the last few. When it ends, the walk is planned to the goal itself, and a
// trip that went wrong after that is told apart from one that went wrong during the long walk by this record.
// The bot's own words about it are no help there: they are lost when the action is cancelled, as it often is in
// exactly those trips. Read by the live trips' meter.
const endsOf = new WeakMap();
const MAX_ENDS = 20;
/** The last few ends of a bot's long walks: { at (ms), why, left (blocks), walked (parts) }. */
export const longWalkEndsOf = bot => endsOf.get(bot) ?? [];
/** Records why a long walk ended, how far from the goal, and after how many parts. */
export function noteEnd(bot, why, left, walked) {
    let ends = endsOf.get(bot);
    if (!ends) endsOf.set(bot, ends = []);
    ends.push({ at: Date.now(), why, left: Math.round(left), walked });
    if (ends.length > MAX_ENDS) ends.shift();
}
