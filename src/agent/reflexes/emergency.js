// SPDX-License-Identifier: CC0-1.0
// What the bot carries for when it goes badly: a totem, a golden apple, and food nobody eats while there is other.
//
//   - A totem of undying saves only from a hand. Hurt, the bot puts one in its off-hand in place of the shield, unless
//     the shield is up; whole again, the shield goes back. With no shield to carry there, the totem stays.
//   - A golden apple is no meal. It is eaten when the bot is badly hurt, and as food only when it starves with nothing
//     else.
//   - Raw chicken, rotten flesh and the like are left alone, until the bot starves with nothing else to eat: they fill
//     more than their hunger or poison takes.
//
// One choice for every meal the bot takes unasked: it stands in the eating plugin's own call (EAT, `choose`), so both
// editions' plugins keep to it, and answers the skills that eat to heal (MEAL_CHOICE). When to eat is meal_time.js's.
import { withoutAction } from '../action_context.js';
import { EAT } from '../body/points.js';
import { editionOf } from '../edition/index.js';
import { itemInUse } from '../hand.js';
import { isAlive } from '../library/alive.js';
import { MEAL_CHOICE } from '../library/points.js';
import { getNearbyEntities } from '../library/world.js';
import { isHostile } from '../../utils/mcdata.js';
import { offHandOf } from './shield.js';

export const TOTEM = 'totem_of_undying';
export const TOTEM_AT = 8;     // health at which the totem goes in the hand: the next two hits could kill
export const WHOLE_AT = 14;    // and at which the shield goes back
export const APPLE_AT = 8;
export const STARVING = 6;     // food at which the bot can no longer sprint, and does not heal
const CLEAR = 6;               // blocks round the bot with no hostile in them: time to eat an apple
const LOOK_MS = 250, AGAIN_MS = 2000, APPLE_MS = 30_000; // an apple heals for a while: not one after another

const PRECIOUS = new Set(['golden_apple', 'enchanted_golden_apple']);
/** Whether an item is food kept for an emergency, a golden apple. */
export const isPrecious = item => PRECIOUS.has(item?.name);
// Worst last. A pufferfish does more harm than it feeds, and a suspicious stew could do anything.
const LAST_RESORT = ['chicken', 'rotten_flesh', 'poisonous_potato', 'spider_eye'];
const NEVER = new Set(['pufferfish', 'suspicious_stew', 'chorus_fruit']);

/**
 * The meal to eat now, or null for none.
 * @param {{name: string}[]} items - what is in the bag
 * @param {Record<string, {foodPoints: number}>} foods - what food is, and how filling
 * @param {{food: number, health?: number, danger?: boolean}} self - `danger`: a hostile mob about
 */
export function chooseMeal(items, foods, { food, health = 20, danger = false }) {
    const edible = items.filter(item => foods[item.name] && !NEVER.has(item.name));
    if (danger && health <= APPLE_AT) {
        const apple = edible.find(item => isPrecious(item));
        if (apple) return apple;
    }
    const plain = edible.filter(item => !isPrecious(item) && !LAST_RESORT.includes(item.name))
        .sort((a, b) => foods[b.name].foodPoints - foods[a.name].foodPoints);
    if (plain.length) return plain[0];
    if (food > STARVING) return null;
    const poor = edible.filter(item => LAST_RESORT.includes(item.name)).sort((a, b) => LAST_RESORT.indexOf(a.name) - LAST_RESORT.indexOf(b.name));
    return poor[0] ?? edible[0] ?? null;
}

/** What belongs in the off-hand now: 'totem_of_undying', 'shield', or null to leave it as it is. */
export function offHandWants({ health, holds, totem, shield, shieldUp }) {
    if (shieldUp) return null;
    // Anything else in that hand was put there on purpose, and gives way only to save the bot's life.
    const ours = holds === null || holds === TOTEM || holds === 'shield';
    if (totem && holds !== TOTEM && (health <= TOTEM_AT || (ours && !shield && holds !== 'shield'))) return TOTEM;
    if (shield && holds === TOTEM && health >= WHOLE_AT) return 'shield';
    return null;
}

// The hand is emptied first where the bag has room: a Bedrock server turns down a swap of what is in it.
async function intoOffHand(bot, item) {
    if (offHandOf(bot) && bot.inventory.emptySlotCount?.() > 0) await bot.unequip('off-hand');
    await bot.equip(bot.inventory.items().find(other => other.name === item.name) ?? item, 'off-hand');
}

/**
 * Sets it up on a module's bot.
 * @param {object} ctx - the module's context
 * @param {object} shield - the bot's shield (shield.js)
 */
export function installEmergency(ctx, shield) {
    const { bot } = ctx;
    const foods = () => editionOf(bot.registry).foodsOf(bot.registry);
    const bag = () => bot.inventory?.items?.() ?? [];
    const hostiles = () => getNearbyEntities(bot, 24).filter(entity => entity !== bot.entity && isHostile(entity) && isAlive(bot, entity));
    const choose = () => chooseMeal(bag(), foods(), { food: bot.food, health: bot.health, danger: hostiles().length > 0 });

    ctx.provide(MEAL_CHOICE, choose);
    ctx.intercept(EAT, 'choose', (next, meal, ...rest) => {
        // A meal named by whoever asked for it is that one.
        if (meal?.food || meal?.name) return next(meal, ...rest);
        const food = choose();
        return food ? next({ food }, ...rest) : Promise.resolve(false);
    });

    let busy = false, waitUntil = 0, ateAt = -Infinity;
    const doing = async work => {
        busy = true;
        // Not the action's that happens to run: stopping that one must not leave the hand half changed.
        try { await withoutAction(work); }
        catch (error) { console.warn('[threat reflexes] In an emergency:', error.message); }
        finally { busy = false; waitUntil = Date.now() + AGAIN_MS; }
    };
    const inNeed = () => {
        const near = hostiles();
        return near.length > 0 && !near.some(entity => entity.position.distanceTo(bot.entity.position) <= CLEAR);
    };
    ctx.every(LOOK_MS, () => {
        if (busy || !bot.entity || !(bot.health > 0) || bot.currentWindow || Date.now() < waitUntil) return;
        const items = bag(), has = name => items.find(item => item.name === name) ?? null;
        const wants = offHandWants({ health: bot.health, holds: offHandOf(bot)?.name ?? null, totem: has(TOTEM), shield: has('shield'), shieldUp: shield.up });
        if (wants) { void doing(() => intoOffHand(bot, has(wants))); return; }
        if (bot.health > APPLE_AT || shield.up || itemInUse(bot) || Date.now() - ateAt < APPLE_MS) return;
        const apple = items.find(item => isPrecious(item));
        if (apple && inNeed()) void doing(async () => { if (await bot.autoEat?.eat({ food: apple }) !== false) ateAt = Date.now(); });
    }).unref?.();
}
