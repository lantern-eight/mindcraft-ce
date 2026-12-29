// SPDX-License-Identifier: CC0-1.0
// An item's name as someone wrote it, held against the names of the game that is played. A name the game has no item for
// is told with names that look like it, and never taken for one of them.

const NAMES_TOLD = 5;

/** A name spelled as the game spells its own. */
export const tidyItemName = name => String(name).trim().toLowerCase().replace(/^minecraft:/, '').replace(/ +/g, '_');

/**
 * @param {string} given - the name as it was written
 * @param {Iterable<string>|null} [names] - every item's name (the edition's `itemNames`); with none known, any name will do
 * @returns {string|null} why it can't be meant, in words, or null
 */
export function notAnItem(given, names) {
    const all = [...names ?? []], name = tidyItemName(given);
    if (!all.length || all.includes(name)) return null;
    const kind = name.split('_').at(-1).replace(/\d+$/, ''), whole = name.replace(/_/g, ''), single = kind.replace(/e?s$/, '');
    const endsIn = word => each => each.split('_').at(-1) === word;
    const alike = [endsIn(kind), endsIn(single), each => each.replace(/_/g, '').includes(whole)].map(like => all.filter(like)).find(found => found.length) ?? [];
    // The shortest are the plainest: oak_log before stripped_dark_oak_log.
    alike.sort((a, b) => a.length - b.length);
    return `names "${given}", which is no item of this game${alike.length ? ` (there is ${alike.slice(0, NAMES_TOLD).join(', ')}${alike.length > NAMES_TOLD ? ' and more' : ''})` : ''}`;
}
