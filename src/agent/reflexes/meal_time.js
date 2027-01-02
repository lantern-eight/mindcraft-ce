// SPDX-License-Identifier: CC0-1.0
// Whether now is a time to eat, for every meal the bot takes unasked: the one that gets its health back (MEAL_TIME), and
// the eating plugin's (EAT, `moment`).
//
// A meal is 1.6 s of standing still with food in the hand, and the swing waits for it. So a player gets away first, or
// fights it out, and eats then. The bot doesn't start a meal:
//   - in a fight, or while a reflex is getting it away;
//   - with a hostile mob within 8 blocks: seen, just out of view, or heard. A zombie covers 8 blocks in about three seconds;
//   - with an archer in line, or a mob aiming that can hit it;
//   - right after a hit.
// With the food at its mouth already, only what reaches it before the meal is over counts: a hit, a mob close by, a shot
// that can hit it. Then it puts the food down.
//
// None of that keeps it from eating for ever. A zombie behind a wall stays near, seen through the window or heard, and
// never comes: each mob counts for eight seconds, and then no more until something hits the bot, or the bot hits it. Walled
// in on every side, only a hit counts.
import { EAT } from '../body/points.js';
import { archerInSight, isSheltered } from '../library/skills.js';
import { MEAL_TIME } from '../tick/points.js';
import { isPrecious, STARVING } from './emergency.js';

export const KEEPS_OFF = 8;    // blocks: a mob this near, and no meal is started
const REACHES = 3.5;           // and this near, one under way is put down
const COUNTS_MS = 8000;        // how long a mob counts that never comes to blows
const FORGOTTEN_MS = 5000;     // one not asked about for this long counts afresh
const HIT_MS = 2000;
const HEARD_MS = 3000;         // a zombie groans every few seconds
const ARCHER_WITHIN = 24;
const LOOK_MS = 100;
const CLOSE = new Set(['very close', 'close']); // as hearing puts it: within 10 blocks

/**
 * What the bot goes by. Pure but for what it keeps: time comes from `now`.
 * @param {{now?: () => number}} [options]
 */
export function createMealTime({ now = Date.now } = {}) {
    const counting = new Map(); // what keeps the bot from a meal -> {from, last}: since when, and when last asked about
    const heard = new Map();    // kind of mob -> when it was last heard close by
    let hitAt = -Infinity;

    // Whether something still counts: for a while from when it first did.
    const counts = key => {
        const t = now();
        let entry = counting.get(key);
        if (!entry || t - entry.last > FORGOTTEN_MS) counting.set(key, entry = { from: t, last: t });
        entry.last = t;
        return t - entry.from < COUNTS_MS;
    };

    return {
        /** A hit from a mob: what was taken for harmless may not be. */
        felt() { hitAt = now(); counting.clear(); },
        /** A mob was hit: it has come to blows. */
        struck(id) { counting.delete(id); },
        /** A sound as fair play hears it (perception's onHeard). @param {boolean} hostile - whether its kind is */
        hear(sound, hostile) {
            if (hostile && !sound.seen && CLOSE.has(sound.distance)) heard.set(sound.subject, now());
        },
        /**
         * @param {object} facts
         * @param {boolean} facts.eating - the food is at its mouth already
         * @param {boolean} facts.busy - in a fight, or being got away
         * @param {boolean} facts.sheltered - walled in on every side
         * @param {{id: number, distance: number, canHit?: boolean}[]} facts.mobs - the hostile mobs the bot knows of
         * @param {number|null} facts.archer - the id of a mob that shoots and has a line to the bot, or null
         */
        isTime({ eating, busy, sheltered, mobs, archer }) {
            const t = now();
            if (t - hitAt < HIT_MS) return false;
            if (sheltered) return true;
            if (busy || mobs.some(mob => mob.canHit)) return false;
            // Every one is asked about, so that they all count from now, not one after the other.
            const near = mobs.filter(mob => mob.distance <= (eating ? REACHES : KEEPS_OFF)).filter(mob => counts(mob.id));
            if (eating) return near.length === 0;
            const inLine = archer !== null && counts(archer);
            const sounds = [...heard].filter(([, at]) => t - at < HEARD_MS).filter(([kind]) => counts(kind));
            return !near.length && !inLine && !sounds.length;
        },
        clear() { counting.clear(); heard.clear(); hitAt = -Infinity; },
    };
}

/**
 * Sets it up on a module's bot.
 * @param {object} ctx - the module's context
 * @param {object} from
 * @param {() => object[]} from.mobs - the hostile mobs the bot knows of, as `mobsAround` gives them, creepers too
 * @param {() => boolean} from.busy - whether the bot is in a fight or a reflex is getting it away
 * @returns {object} what it goes by (createMealTime), to be told of blows and sounds
 */
export function installMealTime(ctx, { mobs, busy }) {
    const { bot } = ctx;
    const mealTime = createMealTime();
    const isTime = (eating = false) => mealTime.isTime({
        eating, busy: busy(), sheltered: isSheltered(bot), mobs: mobs(), archer: archerInSight(bot, ARCHER_WITHIN)?.id ?? null,
    });
    ctx.provide(MEAL_TIME, isTime);
    let askAgainAt = 0; // the plugin of a hungry bot asks at every tick
    ctx.intercept(EAT, 'moment', async (next, meal, ...rest) => {
        // A bot that starves eats all the same, and a golden apple is for just such a moment (emergency.js says when).
        if (bot.food <= STARVING || !bot.entity || isPrecious(meal?.food ?? meal)) return next(meal, ...rest);
        if (Date.now() < askAgainAt) return false;
        if (!isTime()) { askAgainAt = Date.now() + LOOK_MS * 3; return false; }
        const watch = setInterval(() => { if (!isTime(true)) bot.autoEat.cancelEat?.(); }, LOOK_MS);
        try { return await next(meal, ...rest); } finally { clearInterval(watch); }
    });
    return mealTime;
}
