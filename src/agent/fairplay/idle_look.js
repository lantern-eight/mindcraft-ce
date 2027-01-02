// SPDX-License-Identifier: CC0-1.0
// The look-around: where the bot looks while it has nothing to do, and while it waits for something.
//
// Mindcraft's `idle_staring` stares at the nearest mob within ten blocks, or looks a random way every two to
// twelve seconds. Seeing all around that is only for show. Through a player's screen it is the only time an
// idle bot looks about, and it does it badly: a random way can be the same way twice, and staring at one
// zombie turns the second one off the screen, so the bot takes two for one.
//
// This one, registered under the same name and in the same place (so the switch, the profiles and whatever
// pauses it by name keep their meaning):
//   - looks at mobs and players in view the way a person does: holds the look a moment, looks away, looks
//     back, and after a few looks leaves that one alone for a while. With several in view it looks at the
//     middle of them, so none is turned off the screen by a look at another;
//   - otherwise turns toward the way it has looked at least lately, so an idle bot covers the whole circle
//     every few seconds;
//   - turns its head at most once every 600 ms, and never stares at an enderman (the gaze guard keeps every
//     look off their eyes in any case);
//   - gives way to a glance (reflexes/glance.js), which holds the head for a moment, and, through a player's
//     screen, holds still while a hostile mob is in view: the reflexes judge by what is on the screen.
// A bot that waits by its bed, beside a player or at its furnace isn't idle, and has as little to look at. Its look
// (createWaitingLook) turns every two to three seconds to the way it has looked at least lately, and holds still for the
// same things, and while it walks, since the walk steers the head.
// The shape of the gaze, the budget of looks and the floor on head turns are ideas from winnerspiros's
// mindcraft fork (ATTRIBUTION.md); the code is this fork's own.
import * as world from '../library/world.js';
import { editionOf } from '../edition/index.js';
import { looksOf, stalestHeading } from '../perception/look_around.js';
// Only a player or a mob is looked at: an item at the bot's feet had it staring at the ground.
import { isAlive } from '../library/alive.js';

const HOSTILE_WITHIN = 24;          // a hostile mob in view this near holds the gaze where it is
const WITHIN = 10;                  // mobs farther than this aren't looked at, as in the stock mode
const HOLD_MS = [1500, 3500];       // how long a look at a mob is held
const AWAY_MS = [2500, 7000];       // and how long the bot looks elsewhere before looking back
const LOOKS = 3;                    // looks at one mob before it is left alone
const REST_MS = 30_000;             // and for how long
const TURN_FLOOR_MS = 600;          // the least time between two turns of the head
const WANDER_NARROW_MS = [1000, 2500]; // between looks about, through a player's screen: the circle in a few seconds
const WANDER_WIDE_MS = [2000, 12000];  // seeing all around, as the stock mode does
const WAITING_MS = [2000, 3000];       // and while the bot waits for something
const ANOTHER_WAIT_MS = 5000;          // not asked for this long, and what comes is another wait

const seesNarrow = bot => Boolean(looksOf(bot)?.getScreen());
const held = (bot, t) => (looksOf(bot)?.holdUntil ?? 0) > t; // a glance has the head
// A hostile mob in view: the reflexes have the bot's eyes. Through a player's screen any turn, even
// toward it, can turn another off the screen that they need to see.
const watchesMob = bot => world.getNearbyEntities(bot, HOSTILE_WITHIN).some(e => e.lastSeenAt === undefined
    && bot.registry?.entitiesByName?.[e.name]?.type === 'hostile');

// Nobody waits for the turn. One that is cut off halfway, as its action is stopped, rejects, and unheard that would end the bot's process.
function lookWhereStalest(bot, random) {
    const stalest = stalestHeading(bot);
    if (stalest) bot.look(stalest.yaw, -0.35 + random() * 0.4, false)?.catch(() => {});
    return Boolean(stalest);
}

/**
 * The look about of a bot that waits (the WAITING_LOOK slot), asked at least every two seconds while the wait lasts. The first
 * look comes two to three seconds into a wait, so that a short one leaves the bot facing what it is at.
 * @param {object} [options]
 * @param {() => number} [options.now]
 * @param {() => number} [options.random]
 * @returns {(bot: object) => void}
 */
export function createWaitingLook({ now = Date.now, random = Math.random } = {}) {
    let next = 0, asked = -Infinity;
    return bot => {
        if (!bot.entity?.position || !seesNarrow(bot)) return;
        const t = now(), later = () => t + WAITING_MS[0] + random() * (WAITING_MS[1] - WAITING_MS[0]);
        if (t - asked > ANOTHER_WAIT_MS) next = later();
        asked = t;
        if (t < next || held(bot, t) || bot.pathfinder?.isMoving?.() || watchesMob(bot)) return;
        lookWhereStalest(bot, random);
        next = later();
    };
}

/**
 * @param {object} [options]
 * @param {() => number} [options.now]
 * @param {() => number} [options.random]
 * @param {(bot: object) => boolean} [options.narrow] - whether the bot sees through a screen
 * @returns {{mode: object}}
 */
export function createIdleLook({ now = Date.now, random = Math.random, narrow = seesNarrow } = {}) {
    const between = ([lo, hi]) => lo + random() * (hi - lo);
    let target = null;        // { id, phase: 'hold' | 'away', until }
    const budgets = new Map(); // mob id -> { looks, restUntil }
    let nextTurn = 0, nextWander = 0;

    // Where a mob's eyes are: a baby's are half as high (the edition seam knows a baby).
    function eyesOf(bot, mob) {
        const baby = mob.type !== 'player' && editionOf(bot.registry).isBaby(mob, bot.registry);
        return mob.position.offset(0, baby ? mob.height / 2 : mob.height, 0);
    }
    // The one looked at, or the middle of all those in view, so a look at one never turns another away.
    function lookAtMob(bot, mob, mobs) {
        if (mobs.length < 2) { bot.lookAt(eyesOf(bot, mob)); return; }
        const points = mobs.map(m => eyesOf(bot, m));
        const middle = points.reduce((sum, p) => sum.plus(p), points[0].scaled(0)).scaled(1 / points.length);
        bot.lookAt(middle);
    }

    function lookAbout(bot) {
        if (narrow(bot) && lookWhereStalest(bot, random)) return;
        bot.look(random() * Math.PI * 2, (random() * Math.PI / 2) - Math.PI / 4, false);
    }

    // May this mob be looked at now? A few looks, then left alone for a while.
    function mayLookAt(id, t) {
        const budget = budgets.get(id);
        return !budget || budget.looks < LOOKS || t >= budget.restUntil;
    }
    function spendLook(id, t) {
        let budget = budgets.get(id);
        if (!budget || (budget.looks >= LOOKS && t >= budget.restUntil)) budget = { looks: 0, restUntil: 0 };
        budget.looks++;
        if (budget.looks >= LOOKS) budget.restUntil = t + REST_MS;
        budgets.set(id, budget);
    }

    const mode = {
        name: 'idle_staring',
        description: 'Animation to look around at entities when idle.',
        interrupts: [],
        on: true,
        active: false,
        update(agent) {
            const bot = agent.bot;
            if (!bot?.entity?.position) return;
            const t = now();
            if (held(bot, t)) return;
            // Mobs and players in view, live (not one that just slipped out of sight), never an enderman.
            const mobs = world.getNearbyEntities(bot, WITHIN)
                .filter(e => e !== bot.entity && isAlive(bot, e) && e.name !== 'enderman' && e.lastSeenAt === undefined);
            if (narrow(bot) && watchesMob(bot)) return;
            for (const id of budgets.keys()) if (!mobs.some(m => m.id === id) && t >= (budgets.get(id).restUntil || 0)) budgets.delete(id);

            if (target?.phase === 'hold') {
                const mob = mobs.find(m => m.id === target.id);
                if (mob && t < target.until) { lookAtMob(bot, mob, mobs); return; } // following it with the eyes
                // Held long enough, or gone: look away for a while.
                target = mob ? { id: target.id, phase: 'away', until: t + between(AWAY_MS) } : null;
                if (t >= nextTurn) { lookAbout(bot); nextTurn = t + TURN_FLOOR_MS; nextWander = t + between(narrow(bot) ? WANDER_NARROW_MS : WANDER_WIDE_MS); }
                return;
            }
            if (t < nextTurn) return;
            const awayFrom = target?.phase === 'away' && t < target.until ? target.id : null;
            if (target?.phase === 'away' && t >= target.until) target = null;
            const mob = mobs.find(m => m.id !== awayFrom && mayLookAt(m.id, t));
            if (mob) {
                spendLook(mob.id, t);
                target = { id: mob.id, phase: 'hold', until: t + between(HOLD_MS) };
                lookAtMob(bot, mob, mobs);
                nextTurn = t + TURN_FLOOR_MS;
                return;
            }
            if (t >= nextWander) {
                lookAbout(bot);
                nextTurn = t + TURN_FLOOR_MS;
                nextWander = t + between(narrow(bot) ? WANDER_NARROW_MS : WANDER_WIDE_MS);
            }
        },
    };
    return { mode };
}
