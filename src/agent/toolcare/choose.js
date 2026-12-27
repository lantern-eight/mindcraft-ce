// SPDX-License-Identifier: CC0-1.0
// Which tool a walk digs with.
//
// A walk that digs its way (through a hill, down a stair, out of a hole) picks a tool for every block. The
// pathfinder picks the fastest the bot carries, whatever it is: a diamond pickaxe with Fortune on a block of
// dirt in the way, or the last few uses of the only pickaxe, which breaks halfway through a tunnel. A player
// keeps their good tools for the work they are for, digs their way with a plain one, and stops using a tool
// before it breaks. So here:
//   - a tool with only its last few uses left is never chosen (WORN_USES, or WORN_SHARE of all its uses);
//   - a plain tool is chosen over an enchanted one while it digs the block in no more than PLAIN_SLOWER times
//     as long, so a stone pickaxe digs stone before a pickaxe with Silk Touch does, but a plain wooden one
//     doesn't stand in for an enchanted diamond one on obsidian;
//   - a cheap tool is chosen over a dear one the same way: a stone pickaxe digs stone and coal, and the iron one is
//     kept for the diamonds that need it (WORTH, CHEAP_SLOWER);
//   - a tool that gets the block's drop is chosen over one that doesn't, when any does.
// Nothing here touches the game: it is handed the bag's items and a way to time a dig.

// Uses left at or under which a tool is worn: never used on a walk's digs. The larger of the two.
export const WORN_USES = 8;
export const WORN_SHARE = 0.05;
// What a tool is made of, by how hard that is to come by. The materials not named are the dearest.
const WORTH = { wooden: 0, stone: 0, copper: 1, golden: 1, iron: 2 };
const worthOf = item => WORTH[String(item?.name ?? '').split('_')[0]] ?? (usesLeft(item) === null ? 0 : 3);
// How many times as long a cheap tool may take than the fastest, and still be chosen over it: stone against diamond.
export const CHEAP_SLOWER = 2;
// How many times as long a plain tool may take than the fastest tool, and still be chosen over it.
export const PLAIN_SLOWER = 2;

/** How many uses a tool has left, or null for an item that doesn't wear (a block, food, a stick). */
export function usesLeft(item) {
    try {
        const max = item?.maxDurability;
        if (!max) return null;
        return max - (item.durabilityUsed ?? 0);
    } catch {
        return null;
    }
}

/** Whether a tool is down to its last few uses. */
export function isWorn(item) {
    const left = usesLeft(item);
    if (left === null) return false;
    return left <= Math.max(WORN_USES, Math.ceil(item.maxDurability * WORN_SHARE));
}

/** The item's enchantments, as [{ name, lvl }]; none for an item that has none or can't say. */
export function enchantsOf(item) {
    try {
        return Array.isArray(item?.enchants) ? item.enchants : [];
    } catch {
        return [];
    }
}

/**
 * The tool to dig a block with on a walk, from the items in the bot's bag.
 * @param {object} block - the block (prismarine-block: `digTime`, `canHarvest`)
 * @param {object[]} items - the bag's items
 * @param {(block: object, item: object|null) => number} digTimeOf - how long the item takes to dig the block (ms)
 * @returns {object|null} the item, or null when the bag holds nothing that may be used
 */
export function chooseDigTool(block, items, digTimeOf) {
    const usable = items.filter(item => item && !isWorn(item));
    if (!usable.length) return null;
    const harvests = item => typeof block.canHarvest !== 'function' || block.canHarvest(item.type);
    const getting = usable.filter(harvests);
    const pool = getting.length ? getting : usable;
    const timed = pool.map(item => ({ item, ms: digTimeOf(block, item), plain: enchantsOf(item).length === 0 }));
    const fastest = list => list.reduce((best, entry) => (!best || entry.ms < best.ms ? entry : best), null);
    const best = fastest(timed);
    const plain = fastest(timed.filter(entry => entry.plain));
    const kind = plain && plain.ms <= best.ms * PLAIN_SLOWER ? timed.filter(entry => entry.plain) : timed;
    // The cheapest of those that dig about as fast, and the fastest of the cheapest.
    const quick = fastest(kind), near = kind.filter(entry => entry.ms <= quick.ms * CHEAP_SLOWER);
    const least = Math.min(...near.map(entry => worthOf(entry.item)));
    return fastest(near.filter(entry => worthOf(entry.item) === least)).item;
}
