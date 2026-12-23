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
// A walk across country that finds itself underground has taken a wrong turn, and goes back out to the daylight
// and round (long_walk.js, which holds what this shares with the other way of making a long walk).
//
// It runs from travel_guide.js, after any known way has been followed and before goToGoal plans, so it needs no
// hook of its own in skills.js. A stretch is itself a goToGoal: a mark on the bot stops it from stretching again.
import pf from 'mineflayer-pathfinder';
import { fairLegsOf } from './fair_legs.js';
import { onLongWalk, setOnLongWalk, placeOf, deepGoal, wayBack, backToDaylight, daylightWatch, noteEnd, longWalkEndsOf } from './long_walk.js';

export const STRETCH_FROM = 96;
export const STRETCH = 64;
const GAINS = 16;            // how much nearer a stretch must bring the bot to count as headway
const MAX_STRETCHES = 40;    // a bound: 2500 blocks of stretches

/** The last few ends of stretching: { at (ms), why, left (blocks), walked (stretches) }. */
export const stretchEndsOf = longWalkEndsOf;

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
export async function walkInStretches(bot, goal, log = () => {}, { walk = null, between = null, watchMs = undefined, underMs = undefined } = {}) {
    const legs = fairLegsOf(bot);
    if (onLongWalk(bot) || !legs) return 0;
    const to = placeOf(goal);
    if (!to) return 0;
    const left = () => { const p = bot.entity.position; return Math.hypot(to.x - p.x, to.z - p.z); };
    if (left() <= STRETCH_FROM) return 0;
    if (deepGoal(bot, goal)) { noteEnd(bot, 'deep', left(), 0); return 0; }
    walk ??= async (b, g) => (await import('../library/skills.js')).goToGoal(b, g);
    let walked = 0, stale = 0, why = null;
    // The bot is looked at as it goes: a spot in the open joins its trail, and a stretch that has run underground
    // too long is stopped when there is a spot to go back to.
    const watch = daylightWatch(bot, legs, { watchMs, underMs });
    setOnLongWalk(bot, true);
    try {
        while (walked < MAX_STRETCHES && left() > STRETCH_FROM && stale < 2) {
            if (bot.interrupt_code) { noteEnd(bot, 'interrupted', left(), walked); throw new Error('Travel interrupted'); }
            watch.look();
            if (legs.underground?.()) {
                let back = null;
                try {
                    back = await backToDaylight(bot, legs, walk, log);
                } catch (error) {
                    noteEnd(bot, 'interrupted', left(), walked);
                    throw error;
                }
                if (!back?.out) { why = 'underground'; break; }
                noteEnd(bot, 'wentBack', left(), walked);
                watch.inTheOpen();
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
            // Within this much of the goal, across: STRETCH blocks nearer than now. The pathfinder's guess for
            // the way left is the distance to the goal itself, more than the way to the circle by the same
            // amount from every cell, so the search goes just as it would toward a spot on the circle.
            const stretch = new pf.goals.GoalNearXZ(to.x, to.z, before - STRETCH);
            watch.walking(true, stretch);
            try {
                await walk(bot, stretch);
            } catch (error) {
                if (bot.interrupt_code) { noteEnd(bot, 'interrupted', left(), walked); throw error; }
                // A stretch that couldn't be walked all the way is judged, as any, by how far it got.
            } finally {
                watch.walking(false);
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
        watch.stop();
        setOnLongWalk(bot, false);
    }
}
