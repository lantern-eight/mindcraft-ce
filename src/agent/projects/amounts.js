// SPDX-License-Identifier: CC0-1.0
// What a part of the shared project list lacks to be counted. The model that writes it works out the item and how many, or
// estimates: here nothing is read out of its words. Only when a part seems to get or make something, and has no amount, is
// it asked for one, once.

const GETS_OR_MAKES = /^(?:please |go and |go )?(?:gather|collect|mine|chop|shear|harvest|smelt|cook|bake|fetch|get|craft|make|brew)\b/i;
const NAMES_TOLD = 5;

const tidy = item => String(item).trim().toLowerCase().replace(/^minecraft:/, '').replace(/ +/g, '_');

/**
 * @param {{what: string, item?: string, count?: number}} part - as a model wrote it
 * @param {Record<string, object>} [items] - the game's items, by name; without them a name is taken as it is
 * @returns {{part: object, lacks: string|null}} the part with its item's name tidied; `lacks`: what there is to ask, in words
 */
export function readAmount({ what, item: given, count, ...rest }, items) {
    const item = given ? tidy(given) : null, part = { what, ...rest, ...(item ? { item } : {}), ...(count ? { count } : {}) };
    const lacking = why => ({ part, lacks: `"${what.trim().slice(0, 80)}" ${why}` });
    if (item && items && !Object.hasOwn(items, item)) {
        const kind = item.split('_').at(-1), like = Object.keys(items).filter(name => name.split('_').at(-1) === kind).slice(0, NAMES_TOLD);
        return lacking(`names "${given}", which is no item of this game${like.length ? ` (there are ${like.join(', ')})` : ''}`);
    }
    if (item && count) return { part, lacks: null };
    if (item || count) return lacking(item ? 'has no count' : 'has no item');
    return GETS_OR_MAKES.test(what.trim()) ? lacking('has no item and no count') : { part, lacks: null };
}

/** The part for the list when it stays without an amount: nothing of it is counted. */
export const uncounted = ({ item: _item, count: _count, ...part }) => part;

/** The one question about all the parts of a project that lack something. */
export const amountQuestion = lacks => `Not on the list yet: ${lacks.join('; ')}. Send it again with the item's exact name and how many: work it out, or give a good estimate. A part with nothing to count can stay as it is: send the same again.`;
