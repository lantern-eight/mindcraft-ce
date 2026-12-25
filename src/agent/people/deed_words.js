// SPDX-License-Identifier: CC0-1.0
// What someone did for the bot or to it, counted up and put in words. The people's book keeps deeds by the day of the
// calendar, and the diary by its own days.

/** "3 bread and an iron pickaxe" */
export function itemWords(items) {
    const each = Object.entries(items).map(([name, count]) => {
        const words = name.replaceAll('_', ' ');
        return count > 1 ? `${count} ${words}` : `${/^[aeiou]/.test(words) ? 'an' : 'a'} ${words}`;
    });
    return each.length > 1 ? `${each.slice(0, -1).join(', ')} and ${each.at(-1)}` : each[0] ?? 'something';
}

const times = (count, verb) => (count > 1 ? `${verb} ${count} times` : verb);
const IN_WORDS = {
    gift: deed => `Gave you ${itemWords(deed.items ?? {})}`,
    hit: deed => times(deed.times, 'Hit you'),
    killed: deed => times(deed.times, 'Killed you'),
};

/** Counts one more to a deed: `{ kind, times, items }`. `what` and `count` tell a gift. */
export function countDeed(deed, { what = null, count = 1 } = {}) {
    deed.times++;
    if (what) deed.items = { ...deed.items, [what]: (deed.items?.[what] ?? 0) + count };
}

/** A deed in words, or null for one that is not told by itself. */
export const deedWords = deed => IN_WORDS[deed.kind]?.(deed) ?? null;
