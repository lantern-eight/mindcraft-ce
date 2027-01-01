// SPDX-License-Identifier: CC0-1.0
// What a bot does that is brought something by another: it stands still, looks at who comes, and steps up to what lands out of
// its reach. What it was at goes on afterwards from where it was: only its legs are held, and a dig under way is finished.
//
// It waits for so long at the most, and not at all when it can't afford to: in danger, in bed or shut in, or with its hands
// full of something for somebody else.
import { itemInUse } from '../hand.js';
import { isAlive } from '../library/alive.js';
import { stepToward } from '../library/skills.js';
import * as world from '../library/world.js';
import { SHUT_IN } from '../nights/points.js';
import { isHostile } from '../../utils/mcdata.js';

const EVERY_MS = 100;
const WAITS_MS = 15_000;  // for one thing
const IN_ALL_MS = 30_000; // and in any minute, however much is brought
const LEAST_MS = 4_000;   // with less of that left, a throw and a pick-up don't fit in
const DANGER = 16;        // blocks to a hostile in view
const HURT_MS = 5_000;    // since it was last hurt
const NEAR = 6;           // blocks: what is thrown to it lands this near
const LIES_MS = 1_200;    // after this what was thrown lies still
const STEP_MS = 2_500;
const PICKS_UP = 'mode:item_collecting';
const GIVES = /^action:(givePlayer|bringItem)$/;

/** @param {object} ctx - the module's context */
export function createReceiving(ctx) {
    const { agent, bot } = ctx;
    let wait = null; // { from, item, count, had, began, until, lying: Map(what lies there -> since when, or null for what did before), stands, looked, steps }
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
        wait = { from, item, count, had: has(item), began: Date.now(), until: Date.now() + left, lying: new Map(itemsNear().map(({ id }) => [id, null])), stands: false, looked: 0, steps: false };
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

    /** Holds the legs, once they are on the ground: a jump is landed first, and a swim goes on. */
    function standStill() {
        agent.actions.progress?.reset(); // a bot that waits is not stuck
        const { onGround, isInWater } = bot.entity;
        if (!wait.stands && (!onGround || isInWater)) return;
        if (bot.pathfinder) bot.pathfinder.holdUntil = performance.now() + 3 * EVERY_MS;
        if (!wait.stands) bot.clearControlStates();
        wait.stands = true;
    }
    /** What was thrown to it and lies out of its reach by now. */
    function outOfReach() {
        const items = itemsNear();
        for (const { id } of items) if (!wait.lying.has(id)) wait.lying.set(id, Date.now());
        return items.find(({ id }) => wait.lying.get(id) !== null && Date.now() - wait.lying.get(id) >= LIES_MS);
    }
    async function stepUpTo(item) {
        const { lying } = wait;
        wait.steps = true;
        try { await stepToward(bot, item, STEP_MS); } catch (error) { console.warn('[hand-overs]', error.message); }
        lying.set(item.id, Date.now()); // it lies there still: once more in a moment
        if (wait) wait.steps = false;
    }
    /** Turns to who comes, now and then, unless it looks at what it digs or eats. */
    function lookAtThem() {
        if (Date.now() - wait.looked < 1000 || bot.targetDigBlock || itemInUse(bot)) return;
        wait.looked = Date.now();
        const giver = world.getPlayerEntity(bot, wait.from);
        if (giver) bot.lookAt(giver.position.offset(0, giver.eyeHeight ?? 1.62, 0)).catch(() => {});
    }

    return {
        EVERY_MS,
        /** Another bot says that it brings something, `{ item, count }`, or that this is over, `{ over: true }`. Answers whether the bot waits. */
        hears(from, word) {
            if (word?.over === true) { if (wait?.from === from) ends('That was it'); return { waits: false }; }
            if (typeof word?.item !== 'string' || !(word.count > 0)) return { waits: false };
            return { waits: wait ? wait.from === from : begins(from, word) };
        },
        ends,
        /** Called every so often, for as long as the module is on. */
        look() {
            if (!wait) return;
            const over = has(wait.item) >= wait.had + wait.count ? 'All of it is here' : Date.now() >= wait.until ? 'It waited long enough' : keptBy();
            if (over) { ends(over); return; }
            if (doing() === PICKS_UP || wait.steps) return;
            standStill();
            const item = wait.stands && !bot.targetDigBlock ? outOfReach() : null;
            if (item) void stepUpTo(item); else lookAtThem();
        },
    };
}
