// SPDX-License-Identifier: CC0-1.0
// What an action changed in the bag, and the line that says so. Plain code: it is handed counts and words.

/** The most kinds of item one line names. */
const MOST = 10;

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
