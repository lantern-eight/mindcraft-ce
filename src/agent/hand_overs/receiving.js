// SPDX-License-Identifier: CC0-1.0
// What a bot does that is brought something by another: it stands still, turns to who comes, and steps up to what lands out of
// its reach. What it was at goes on afterwards from where it was: only its legs are held, and a dig under way is finished.
//
// It waits for so long at the most, and not at all when it can't afford to: in danger, in bed or shut in, or with its hands
// full of something for somebody else.
import { itemInUse } from '../hand.js';
import { isAlive } from '../library/alive.js';
import { stepToward } from '../library/skills.js';
import * as world from '../library/world.js';
import { SHUT_IN } from '../nights/points.js';
import { lookAround } from '../perception/look_around.js';
import { isHostile } from '../../utils/mcdata.js';

const EVERY_MS = 100;
const WAITS_MS = 15_000;  // for one thing
const IN_ALL_MS = 30_000; // and in any minute, however much is brought
const LEAST_MS = 4_000;   // with less of that left, a throw and a pick-up don't fit in
const DANGER = 16;        // blocks to a hostile in view
const HURT_MS = 5_000;    // since it was last hurt
const NEAR = 6;           // blocks: what is thrown to it lands this near
const LIES_MS = 1_200;    // after this what was thrown lies still, and is on its way into the bag if it is in reach
const STEP_MS = 2_500;
const TURNS_MS = 5_000;   // from one turn round to the next
const PICKS_UP = 'mode:item_collecting';
const GIVES = /^action:(givePlayer|bringItem)$/;

/** @param {object} ctx - the module's context */
export function createReceiving(ctx) {
    const { agent, bot } = ctx;
    // { from, item, count, had, began, until, before: the ids of what lay there already, thrown: when it was, or 0, stands,
    //   looked and turned: when it last did, busy: at a turn or a step }
    let wait = null;
    let waited = []; // the waits of the last minute: { at, ms }

    const has = item => bot.inventory.items().filter(({ name }) => name === item).reduce((sum, { count }) => sum + count, 0);
    const doing = () => (agent.isIdle() ? '' : agent.actions.currentActionLabel);
    const itemsNear = () => world.getNearbyEntities(bot, NEAR).filter(({ name }) => name === 'item');
    const isHostileNear = () => world.getNearbyEntities(bot, DANGER).some(entity => isHostile(entity) && isAlive(bot, entity) && entity.lastSeenAt === undefined);
    /** What keeps it from standing about now, or null. What a reflex of its own is at comes first, but for the one that picks things up. */
    function keptBy() {
        const label = doing();
        if (!bot.entity || !(bot.health > 0) || bot.isSleeping || ctx.ask(SHUT_IN)()) return 'out of reach';
        if (GIVES.test(label) || (label.startsWith('mode:') && label !== PICKS_UP)) return `at ${label}`;
        return Date.now() - (bot.lastDamageTime ?? 0) <= HURT_MS || isHostileNear() ? 'in danger' : null;
    }
    function timeLeft() {
        waited = waited.filter(({ at }) => Date.now() - at < 60_000);
        return Math.min(WAITS_MS, IN_ALL_MS - waited.reduce((sum, { ms }) => sum + ms, 0));
    }

    function begins(from, { item, count }) {
        const left = timeLeft(), kept = !bot.players?.[from] ? 'not in this world' : left < LEAST_MS ? 'has waited enough' : keptBy();
        console.log(`[hand-overs] ${from} brings ${count} ${item}: ${kept ? `it does not wait, ${kept}` : 'it waits'}.`);
        if (kept) return false;
        wait = { from, item, count, had: has(item), began: Date.now(), until: Date.now() + left, before: new Set(itemsNear().map(({ id }) => id)), thrown: 0, stands: false, looked: 0, turned: 0, busy: false };
        return true;
    }
    function ends(why) {
        if (!wait) return;
        const { from, item, had, began } = wait;
        console.log(`[hand-overs] ${why}: ${has(item) - had} ${item} of ${from}'s came, in ${((Date.now() - began) / 1000).toFixed(1)} s.`);
        waited.push({ at: began, ms: Date.now() - began });
        wait = null;
        if (bot.pathfinder) bot.pathfinder.holdUntil = 0;
    }

    /** Keeps the walk it was on from going on, once its feet are on the ground: a jump is landed first, and a swim goes on. */
    function standStill() {
        agent.actions.progress?.reset(); // a bot that waits is not stuck
        const { onGround, isInWater } = bot.entity;
        if (!wait.stands && (!onGround || isInWater)) return;
        if (bot.pathfinder) bot.pathfinder.holdUntil = performance.now() + 3 * EVERY_MS;
        if (!wait.stands) bot.clearControlStates();
        wait.stands = true;
    }
    const cameDown = () => itemsNear().find(({ id }) => !wait.before.has(id));
    /** A turn or a step, one at a time. */
    async function takesAMoment(does) {
        const mine = wait;
        mine.busy = true;
        try { await does(mine); } catch (error) { console.warn('[hand-overs]', error.message); }
        mine.busy = false;
    }
    const isAtWork = () => Boolean(bot.targetDigBlock || itemInUse(bot)); // and looks at what it digs or eats
    /**
     * Turns to who comes, now and then, and once they have thrown it steps up to what lies there still. Through a player's
     * screen they can be behind it, and so can what they threw: then it turns round until it sees them, or that.
     */
    function looksOut() {
        if (isAtWork()) return;
        const giver = () => world.getPlayerEntity(bot, wait.from);
        const isDown = wait.thrown && Date.now() - wait.thrown >= LIES_MS, sees = isDown ? cameDown : giver;
        const seen = sees(), t = Date.now();
        if (isDown && seen) {
            void takesAMoment(mine => stepToward(bot, seen, STEP_MS, () => wait !== mine));
        } else if (!seen && t - wait.turned > TURNS_MS) {
            wait.turned = t;
            void takesAMoment(mine => lookAround(bot, { since: t, stop: () => wait !== mine || isAtWork() || Boolean(sees()) }));
        } else if (seen && t - wait.looked >= 1000) {
            wait.looked = t;
            void takesAMoment(() => bot.lookAt(seen.position.offset(0, seen.eyeHeight ?? 1.62, 0)));
        }
    }

    return {
        EVERY_MS,
        /** Another bot says that it brings something, `{ item, count }`, has thrown it, `{ thrown: true }`, or that this is over, `{ over: true }`. Answers whether the bot waits. */
        hears(from, word) {
            if (word?.over === true) { if (wait?.from === from) ends('That was it'); return { waits: false }; }
            if (word?.thrown === true && wait?.from === from) Object.assign(wait, { thrown: Date.now(), turned: 0 });
            if (typeof word?.item !== 'string' || !(word.count > 0)) return { waits: wait?.from === from };
            return { waits: wait ? wait.from === from : begins(from, word) };
        },
        ends,
        /** Called every so often, for as long as the module is on. */
        look() {
            if (!wait) return;
            const over = has(wait.item) >= wait.had + wait.count ? 'All of it is here' : Date.now() >= wait.until ? 'It waited long enough' : keptBy();
            if (over) { ends(over); return; }
            if (doing() === PICKS_UP) return;
            standStill();
            if (wait.stands && !wait.busy) looksOut();
        },
    };
}
