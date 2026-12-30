// SPDX-License-Identifier: CC0-1.0
// The shield: a carried shield goes in the off-hand, and goes up where a player would raise it.
//
//   createShield(bot)            the bot's shield: put it in the off-hand, raise it, lower it
//   shotComing(mobs)             the mob about to loose a shot at the bot, to hold the shield up against
//   shareEating(ctx)             the eating plugin's meals wait while the shield is up
//
// The moves that raise it are the fight (melee.js), the back-out of range from an archer with no cover near
// (moves.js, for the mob reflex), and the back-off from a lit creeper the bot can't get clear of in time
// (moves.js, for the creeper reflex). Each asks, step by step, whether to hold the shield up, and the rest of
// the time it is down.
//
// How it is used, and why:
//   - **Up only while the bot stands still.** The game slows a player with a shield up to a fifth of a walk
//     and lets them neither sprint nor swing. mineflayer's physics doesn't slow the bot, so a bot walking
//     behind its shield would move faster than any player can. So it stands while the shield is up, and
//     lowers it to move or to swing.
//   - **Up when the shot comes, not while an archer is about.** A skeleton holds its bow up all the while it
//     has a target, and draws it for about a second before each arrow; a player raises the shield while it
//     draws and runs in between. That is the tell asked of the edition seam (isDrawing). Bedrock shows no
//     draw, so there a skeleton's shots come with no tell, and the bot meets archers as before.
//     A crossbow shows its bolt a second or two ahead, so the shield waits for the end of that (loaded_crossbow.js).
//   - **Up until the arrow lands.** The draw ends as the arrow is loosed, and the arrow is still on its way:
//     half a second at most across an archer's range. The shield stays up that long after the draw ends.
//   - **Against a thrower with no tell, while it comes.** A frostbite throws its ice balls with nothing to
//     see first, too often to move between throws. The shield is up while one comes nearer, and comes down
//     for a few seconds when it doesn't: the bot goes to it or gets out of its range (STEADY).
//   - **Only when it covers every archer.** A shield covers the side it faces. With archers aiming from two
//     sides, facing one turns the bot's back to the other, and it never closes on either: in the arena two
//     skeletons on either side of the bot cost it 16 damage round its shield. Then it fights on unshielded,
//     as it did before it had one.
//   - **Never against a witch** (wehos/mc-agent-neko): its splash potions land round a shield.
//   - **One use of the hand at a time** (src/agent/hand.js, the bot's one record of its hand): the shield
//     doesn't go up in the middle of a meal, and a meal waits for it to come down. A player can do only one of
//     raising a shield, eating and drawing a bow at a time. Left alone, the eating plugin would take food in
//     hand and drop the shield in the middle of a block, and the shield would cut a meal short.
//     (asanrivas/mindcraft found the same with mineflayer-pvp and auto-eat: one owner at a time.)
// Raising it is the edition's answer (raiseShield): using the off-hand on Java, sneaking on Bedrock.
import { editionOf } from '../edition/index.js';
import { withoutAction } from '../action_context.js';
import { takeHand } from '../hand.js';
import { EAT } from '../body/points.js';

export const SHIELD = 'shield';
export const BLOCK_WITHIN = 16;     // an archer's range: a skeleton shoots from about 15 blocks
export const AFTER_SHOT_MS = 600;   // an arrow crosses an archer's range in half a second
const COVER_DEGREES = 60;           // archers within this of the one faced are behind the same shield (the
                                    // game covers 90 degrees either side; archers strafe as they shoot)
const OFF_HAND_SLOT = 45;           // mineflayer's slot for the off-hand, on both editions
// Mobs whose attacks a shield doesn't stop.
const UNBLOCKED = new Set(['witch']);
// Mobs that throw with no tell: about to loose a shot all the while they have a target (isDrawing). A frostbite
// throws an ice ball every second or two and walks up to its target meanwhile. A bot that only stands with its
// shield up would stand for as long as one that can't reach it goes on throwing, so the shield is held against
// such a mob while it comes nearer, and when it has come no nearer for STANDS_MS the shield stays down for
// MOVES_MS: time for the fight to close with it, or for a move away to get out of its range. It is one count for
// all of them: with two about, whichever is nearer changes from step to step, and one that comes nearer is reason
// enough to stand. A mob that hasn't been the one to block for AFRESH_MS (it came to blows, or went out of sight)
// is measured from where it is when it throws again, and when none has been, the whole count starts again.
const STEADY = new Set(['frostbite']);
export const STANDS_MS = 4000;
export const MOVES_MS = 3000;
export const AFRESH_MS = 1000;

/**
 * Settings the fight arena may change to measure them (tests/live/fight_arena.js). Not a player's setting:
 * what the arena shows to pay is what the bot does.
 *   betweenSwings  raise it while the weapon recharges, with the mob in reach. Off: in the Java arena it saved
 *                  nothing and cost a little (a lone skeleton 4 damage instead of none), as LarsHamb's
 *                  arena found too
 *   beat           where the game shows no bow drawn (Bedrock), raise it as an archer's next shot is due, by the
 *                  beat of its shots heard (shot_beat.js), when backing out of its range. Off only to measure
 *                  what that gives. (The fight doesn't keep the beat: in the Bedrock arena it blocked about an
 *                  arrow a round, and cost more in time stood still.)
 */
export const shieldTuning = { betweenSwings: false, beat: true };

/** What is in the bot's off-hand, or null. */
export function offHandOf(bot) {
    const slot = typeof bot.getEquipmentDestSlot === 'function' ? bot.getEquipmentDestSlot('off-hand') : OFF_HAND_SLOT;
    return bot.inventory?.slots?.[slot ?? OFF_HAND_SLOT] ?? null;
}

/**
 * The mob to hold the shield up against now: the nearest one in view about to loose a shot, within an
 * archer's range, when every other mob in view aiming at the bot is on the same side. Null when none is, or
 * when the archers are on more than one side.
 * @param {object[]} mobs - from mobsAround (mobs.js): {seenNow, drawing, aiming, distance, position, name, ...}
 * @param {{x:number, z:number}} at - where the bot stands
 */
export function shotComing(mobs, at) {
    const shooter = mobs
        .filter(mob => mob.seenNow && mob.drawing && mob.distance <= BLOCK_WITHIN && !UNBLOCKED.has(mob.name))
        .sort((a, b) => a.distance - b.distance)[0];
    if (!shooter) return null;
    const facing = Math.atan2(shooter.position.z - at.z, shooter.position.x - at.x);
    const covered = mob => {
        let turn = Math.abs(Math.atan2(mob.position.z - at.z, mob.position.x - at.x) - facing);
        if (turn > Math.PI) turn = 2 * Math.PI - turn;
        return turn <= COVER_DEGREES * Math.PI / 180;
    };
    const others = mobs.filter(mob => mob !== shooter && mob.seenNow && (mob.aiming || mob.drawing) && mob.distance <= BLOCK_WITHIN);
    return others.every(covered) ? shooter : null;
}

/**
 * What to hold the shield up against, step by step: the mob about to shoot, and for a moment after its
 * draw ends, the same mob, whose arrow is on its way. A thrower with no tell (STEADY) only while it comes nearer.
 * @param {() => number} [now]
 * @returns {(coming: object|null) => number|null} given the mob shotComing found now (or null), the id of the
 *     mob to block now, or null
 */
export function shotWindow(now = Date.now) {
    let last = null, until = -Infinity;
    // The throwers with no tell: how near each has come (id -> {distance, at}), when one last came nearer, when one
    // was last there to block, and until when the bot moves instead.
    const nearest = new Map();
    let nearerAt = -Infinity, throwingAt = -Infinity, movesUntil = -Infinity;
    const standsAgainst = mob => {
        const t = now();
        if (t < movesUntil) return false;
        if (t - throwingAt > AFRESH_MS) { nearest.clear(); nearerAt = t; }
        throwingAt = t;
        const before = nearest.get(mob.id);
        const fresh = !before || t - before.at > AFRESH_MS;
        const nearer = !fresh && mob.distance <= before.distance - 1;
        if (nearer) nearerAt = t;
        nearest.set(mob.id, { distance: fresh || nearer ? mob.distance : before.distance, at: t });
        if (t - nearerAt < STANDS_MS) return true;
        // None is coming: the bot moves for a while, and what it stands against after is counted afresh.
        movesUntil = t + MOVES_MS;
        throwingAt = -Infinity;
        return false;
    };
    return coming => {
        if (coming && STEADY.has(coming.name) && !standsAgainst(coming)) coming = null;
        if (coming) { last = coming.id; until = now() + AFTER_SHOT_MS; return last; }
        return now() < until ? last : null;
    };
}

/**
 * The bot's shield.
 * @param {object} bot
 * @param {object} [options]
 * @param {() => number} [options.now]
 */
export function createShield(bot, { now = Date.now } = {}) {
    let up = false, raisedAt = null;
    let release = null; // gives the hand back (hand.js), while it is up
    const edition = () => editionOf(bot.registry);
    const has = () => offHandOf(bot)?.name === 'shield';

    return {
        /** Whether it is up now. */
        get up() { return up; },
        /** When it went up, or null while it is down. */
        get raisedAt() { return raisedAt; },
        /** Whether a shield is in the off-hand. */
        has,
        /**
         * Puts a carried shield in the off-hand, when the off-hand is empty: a player keeps one there. Whatever
         * else the off-hand holds was put there on purpose, and stays. Inside an action, like any equip.
         * @returns {Promise<boolean>} whether a shield is in the off-hand now
         */
        async ready() {
            if (has()) return true;
            const carried = bot.inventory?.items?.().find(item => item.name === 'shield');
            if (!carried || offHandOf(bot)) return false;
            try { await bot.equip(carried, 'off-hand'); } catch { /* the next move tries again */ }
            return has();
        },
        /**
         * Raises it, if there is one in the off-hand and the hand is free (not in the middle of a meal).
         * The caller stands still while it is up.
         * @returns {boolean} whether it is up
         */
        raise() {
            if (up) return true;
            if (!has()) return false;
            release = takeHand(bot, SHIELD);
            if (!release) return false;
            edition().raiseShield(bot, true);
            up = true;
            raisedAt = now();
            return true;
        },
        /** Lowers it, if it is up. Also once the action that raised it is over, so it is never left up. */
        lower() {
            if (!up) return;
            up = false;
            raisedAt = null;
            // An action that was stopped turns down its own controls (action_context.js); this one must go through.
            withoutAction(() => edition().raiseShield(bot, false));
            release?.();
            release = null;
        },
    };
}

/**
 * Makes the bot's eating plugin wait for the hand, and pass up a meal while something else has it (the shield,
 * a drawn bow). Both editions' plugins sit at `bot.autoEat` and start every meal through its `eat` (the Java
 * plugin's look at hunger calls `this.eat()`, Bedrock's calls `eat` on the object it handed out), so standing in
 * that one call (the `share` band of a meal, body/points.js) covers every meal they start. A meal passed up is no
 * error: the plugin looks at hunger again in a tick or a second, and eats once the hand is free.
 * The model's own `!consume` command runs as an action, and every use of the shield runs inside a reflex's
 * action too, so the two never overlap: starting one action stops the other.
 * A bot with no eating plugin has nothing to share, and nothing happens.
 * @param {object} ctx - the module's context
 */
export function shareEating(ctx) {
    const bot = ctx.agent.bot;
    ctx.intercept(EAT, 'share', async (next, ...args) => {
        const release = takeHand(bot, 'eat');
        if (!release) return false;
        try {
            return await next(...args);
        } finally {
            release();
        }
    });
}
