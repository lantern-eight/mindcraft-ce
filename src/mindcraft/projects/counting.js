// SPDX-License-Identifier: CC0-1.0
// How much there is for each part of the shared project list that is an amount of an item. What lies in one bag or chest
// counts once: two parts of 150 stone each are not both full with 150 there.
//
// A finished part keeps what it was finished with (`kept`), until that is used up or handed over: so long it is not there
// for another part of the same item.

/**
 * @param {{part: object, reach: Set<string>}[]} parts - the parts of one item, each with the stores its project may count
 * @param {Map<string, number>} stores - how much of the item is in each: `bag:<bot>`, `chest:<place>`
 * @param {Map<string, number>} before - the same, when it was last counted
 * @returns {Map<object, number>} how much there is for each part that is not finished, and no more than it asks for
 */
export function countParts(parts, stores, before) {
    let used = -[...stores].reduce((sum, [store, amount]) => sum + (before.has(store) || store.startsWith('chest:') ? amount : 0), 0);
    for (const [store, amount] of before) if (stores.has(store)) used += amount;
    const done = parts.filter(({ part }) => part.state === 'done');
    for (const { part } of done) {
        const gone = Math.min(part.kept ?? 0, Math.max(used, 0));
        part.kept = (part.kept ?? 0) - gone;
        used -= gone;
    }

    const left = new Map(stores);
    const draw = ({ reach }, need, from = [...reach]) => {
        let got = 0;
        for (const store of from) {
            if (!reach.has(store)) continue;
            const some = Math.min(left.get(store) ?? 0, need - got);
            left.set(store, (left.get(store) ?? 0) - some);
            got += some;
        }
        return got;
    };
    const own = ({ part }) => [`bag:${part.who}`];
    for (const each of done) { const near = draw(each, each.part.kept, own(each)); draw(each, each.part.kept - near); }
    const open = parts.filter(({ part }) => part.state !== 'done').sort((a, b) => (b.part.state === 'taken') - (a.part.state === 'taken') || a.part.id - b.part.id);
    const had = new Map(open.map(each => [each, draw(each, each.part.count, own(each))])); // what somebody carries is for their own part first
    for (const each of open) had.set(each, had.get(each) + draw(each, each.part.count - had.get(each)));
    return new Map(open.map(each => [each.part, had.get(each)]));
}
