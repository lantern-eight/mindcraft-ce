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

const STRETCHING = Symbol('stretching');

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
 * @returns {Promise<number>} how many stretches were walked
 */
export async function walkInStretches(bot, goal, log = () => {}, { walk = null, between = null } = {}) {
    if (bot[STRETCHING] || !fairLegsOf(bot)) return 0;
    const to = placeOf(goal);
    if (!to) return 0;
    const left = () => { const p = bot.entity.position; return Math.hypot(to.x - p.x, to.z - p.z); };
    if (left() <= STRETCH_FROM) return 0;
    const deep = () => typeof goal.y === 'number' && goal.y < DEEP_GOAL_Y && bot.entity.position.y - goal.y > DEEP_BELOW;
    if (deep()) { noteEnd(bot, 'deep', left(), 0); return 0; }
    walk ??= async (b, g) => (await import('../library/skills.js')).goToGoal(b, g);
    let walked = 0, stale = 0, why = null;
    bot[STRETCHING] = true;
    try {
        while (walked < MAX_STRETCHES && left() > STRETCH_FROM && stale < 2) {
            if (bot.interrupt_code) { noteEnd(bot, 'interrupted', left(), walked); throw new Error('Travel interrupted'); }
            if (fairLegsOf(bot)?.underground?.()) { why = 'underground'; break; }
            // The way the bot knows is looked for again between stretches, not only when the walk began: a trip
            // back whose trail broke where it fell down a cliff sets off across country, and passes near the
            // part of its trail that leads home only later.
            if (walked && between) {
                await between();
                if (left() <= STRETCH_FROM) { why = 'near'; break; }
            }
            const before = left();
            walked++;
            try {
                // Within this much of the goal, across: STRETCH blocks nearer than now. The pathfinder's guess for
                // the way left is the distance to the goal itself, more than the way to the circle by the same
                // amount from every cell, so the search goes just as it would toward a spot on the circle.
                await walk(bot, new pf.goals.GoalNearXZ(to.x, to.z, before - STRETCH));
            } catch (error) {
                if (bot.interrupt_code) { noteEnd(bot, 'interrupted', left(), walked); throw error; }
                // A stretch that couldn't be walked all the way is judged, as any, by how far it got.
            }
            stale = before - left() >= GAINS ? 0 : stale + 1;
        }
        why ??= left() <= STRETCH_FROM ? 'near' : stale >= 2 ? 'stale' : 'most';
        noteEnd(bot, why, left(), walked);
        if (walked) log(bot, `Walked ${walked} stretches toward the goal; ${Math.round(left())} blocks left.`);
        return walked;
    } finally {
        delete bot[STRETCHING];
    }
}
