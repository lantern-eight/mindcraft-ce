// SPDX-License-Identifier: CC0-1.0
// What an action changed in the bag, and the line that says so. Plain code: it is handed counts and words.
import { getInventoryCounts } from '../library/world.js';

/** The most kinds of item one line names. */
const MOST = 10;
/** Where the inventory window keeps the armor the bot wears. */
const WORN = [5, 6, 7, 8];

/**
 * Everything the bot has, by name: what it carries, what it holds in either hand, and what it wears. Armor put on is
 * still had, so putting it on changes nothing here.
 * @param {object} bot
 * @returns {Record<string, number>|null} null while the bot has no inventory to read
 */
export function everythingHad(bot) {
    const slots = bot?.inventory?.slots;
    if (!Array.isArray(slots)) return null;
    const counts = getInventoryCounts(bot);
    for (const slot of WORN) if (slots[slot]?.name) counts[slots[slot].name] = (counts[slots[slot].name] ?? 0) + slots[slot].count;
    return counts;
}

/**
 * What changed between two counts: what was gained first, then what is gone.
 * @returns {[string, number][]} each item's name and by how many it changed
 */
export function changesBetween(before, after) {
    const changes = [...new Set([...Object.keys(before), ...Object.keys(after)])]
        .map(name => [name, (after[name] ?? 0) - (before[name] ?? 0)])
        .filter(([, by]) => by !== 0);
    return [...changes.filter(([, by]) => by > 0), ...changes.filter(([, by]) => by < 0)];
}

/** Whether a result's own words give every one of these counts already ("Collected 3 raw_iron."). */
export function saysAll(words, changes) {
    const text = words.toLowerCase().replaceAll('_', ' ');
    return changes.every(([name, by]) => new RegExp(`(?<![\\w.])${Math.abs(by)} (?:x )?${name.replaceAll('_', ' ')}s?\\b`).test(text));
}

/** The line itself: `[Bag: +3 raw_iron, -1 coal]`, or `[Bag: no change]`. */
export function bagLine(changes) {
    if (!changes.length) return '[Bag: no change]';
    const named = changes.slice(0, MOST).map(([name, by]) => `${by > 0 ? '+' : ''}${by} ${name}`);
    const more = changes.length - named.length;
    return `[Bag: ${named.join(', ')}${more > 0 ? `, and ${more} more kinds changed` : ''}]`;
}
