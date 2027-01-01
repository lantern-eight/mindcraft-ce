// SPDX-License-Identifier: CC0-1.0
// Everything the bot has, wherever it has it. What it carries is counted by `getInventoryCounts` (world.js), which
// leaves out the armor it wears.
import { editionOf } from '../edition/index.js';
import { getInventoryCounts } from './world.js';

/** Where the inventory window keeps the armor the bot wears. */
const WORN = [5, 6, 7, 8];

/**
 * What the bot has, by name: what it carries, what it holds in either hand, and what it wears. Armor put on is still
 * had, so putting it on changes nothing here.
 * @param {object} bot
 * @returns {Record<string, number>|null} null while the bot has no inventory to read
 */
export function everythingHad(bot) {
    const slots = bot?.inventory?.slots;
    // A bag that lists its items and shows no slots says nothing of what is worn.
    const counts = Array.isArray(slots) ? getInventoryCounts(bot) : bot?.inventory?.items ? {} : null;
    const rest = Array.isArray(slots) ? WORN.map(slot => slots[slot]) : counts && bot.inventory.items();
    for (const { name, count } of (rest ?? []).filter(item => item?.name)) counts[name] = (counts[name] ?? 0) + count;
    return counts;
}

/**
 * The names of what the bot eats unless it starves: what its own meals leave alone (rotten flesh, raw chicken) is not
 * among them.
 * @param {object} bot
 * @param {object} [foods] - the food table, from the edition when left out
 * @returns {string[]}
 */
export function foodNames(bot, foods = editionOf(bot.registry).foodsOf(bot.registry)) {
    const leftAlone = bot.autoEat?.opts?.bannedFood ?? [];
    return Object.keys(foods).filter(name => !leftAlone.includes(name));
}

/** How many pieces of food the bot carries, of `foodNames`. */
export function foodCarried(bot, foods) {
    const eaten = new Set(foodNames(bot, foods));
    return bot.inventory.items().filter(item => eaten.has(item.name)).reduce((total, item) => total + item.count, 0);
}

/**
 * How much raw chicken the bot carries. It feeds like any food and can make who eats it ill, so the bot's own meals leave
 * it for when it starves.
 * @param {object} bot
 */
export function rawChickenCarried(bot) {
    return bot.inventory.items().filter(item => item.name === 'chicken').reduce((total, item) => total + item.count, 0);
}
