// SPDX-License-Identifier: CC0-1.0
// A chest of the bot's own where it stands: one it carries, or one it makes of the wood it has.
import * as skills from '../library/skills.js';
import * as world from '../library/world.js';
import { worldQueries } from '../library/world_queries.js';

const PLANKS = 8, TABLE_PLANKS = 4;
const isLog = name => /_(log|stem|wood|hyphae)$/.test(name);
const planksOf = log => `${log.replace(/^stripped_/, '').replace(/_(log|stem|wood|hyphae)$/, '')}_planks`;

/**
 * What of the bag makes a chest: the planks to saw first, as `{planks, times}` for each kind of log, or null when there is
 * not enough wood.
 * @param {Object<string, number>} bag - counts by item
 * @param {boolean} table - whether there is a crafting table to use
 */
export function woodForChest(bag, table) {
    let short = PLANKS + (table ? 0 : TABLE_PLANKS);
    for (const [name, n] of Object.entries(bag)) if (name.endsWith('_planks')) short -= n;
    const saw = [];
    for (const [name, n] of Object.entries(bag).filter(([log]) => isLog(log)).sort((a, b) => b[1] - a[1])) {
        const times = Math.min(n, Math.ceil(short / 4));
        if (times <= 0) break;
        saw.push({ planks: planksOf(name), times });
        short -= 4 * times;
    }
    return short > 0 ? null : saw;
}

const bagOf = bot => world.getInventoryCounts(bot);
const has = (bot, name) => (bagOf(bot)[name] ?? 0) > 0;

async function makeChest(bot) {
    const table = has(bot, 'crafting_table') || Boolean(world.getNearestBlock(bot, 'crafting_table', 16));
    const saw = woodForChest(bagOf(bot), table);
    if (!saw || bot.inventory.emptySlotCount?.() === 0) return false;
    for (const { planks, times } of saw) if (!await skills.craftRecipe(bot, planks, times)) return false;
    await skills.craftRecipe(bot, 'chest', 1);
    return has(bot, 'chest');
}

/** A free cell near the bot that a chest can stand in and be opened, off a passage where there is room for that. */
function freeCell(bot) {
    for (const size of [2, 1]) {
        const cell = world.getNearestFreeSpace(bot, size, 4);
        // A block on top of a chest keeps it shut.
        if (cell && worldQueries(bot).blockAt(bot, cell.offset(0, 1, 0))?.boundingBox === 'empty') return cell;
    }
    return null;
}

/** Whether the bot can have a chest: it carries one, or the wood for one. */
export const canHaveChest = bot => has(bot, 'chest') || woodForChest(bagOf(bot), has(bot, 'crafting_table')) !== null;

/**
 * Puts a chest down near the bot, made first if it carries none.
 * @returns {Promise<{x: number, y: number, z: number}|null>} where it stands
 */
export async function putDownChest(bot) {
    if (!has(bot, 'chest') && !await makeChest(bot)) return null;
    const cell = freeCell(bot);
    if (!cell || !await skills.placeBlock(bot, 'chest', cell.x, cell.y, cell.z)) return null;
    return { x: cell.x, y: cell.y, z: cell.z };
}
