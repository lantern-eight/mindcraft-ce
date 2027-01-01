// SPDX-License-Identifier: CC0-1.0
// How much there is for each part of the shared project list that is an amount of an item. What lies in one bag or chest
// counts once: two parts of 150 stone each are not both full with 150 there.
//
// What the bots used up of an item, a bed made of the wool or a meal of the beef, stays counted for the part it was for
// (`used`): it was there. What was lost is counted no more.
//
// A finished part keeps what it was finished with (`kept`), until that is used up or handed over: so long it is not there
// for another part of the same item.

/** How many of its item a part is short of, beside those that were used up for it. */
export const stillNeeds = part => Math.max(0, part.count - (part.used ?? 0));

/**
 * @param {{part: object, reach: Set<string>}[]} parts - the parts of one item, each with the stores its project may count
 * @param {Map<string, number>} stores - how much of the item is in each: `bag:<bot>`, `chest:<place>`
 * @param {Map<string, number>} before - the same, when it was last counted
 * @param {Map<string, number>} [used] - how many each bot used since then
 * @returns {Map<object, number>} how much there is for each part that is not finished, and no more than it asks for
 */
export function countParts(parts, stores, before, used = new Map()) {
    let gone = -[...stores].reduce((sum, [store, amount]) => sum + (before.has(store) || store.startsWith('chest:') ? amount : 0), 0);
    for (const [store, amount] of before) if (stores.has(store)) gone += amount;
    const done = parts.filter(({ part }) => part.state === 'done'), open = parts.filter(({ part }) => part.state !== 'done');
    let ofDone = 0;
    for (const { part } of done) {
        const some = Math.min(part.kept ?? 0, Math.max(gone, 0));
        part.kept = (part.kept ?? 0) - some;
        gone -= some;
        ofDone += some;
    }
    for (const [bot, amount] of used) {
        let over = Math.max(0, amount - ofDone);
        ofDone = Math.max(0, ofDone - amount);
        for (const { part } of open.filter(({ reach }) => reach.has(`bag:${bot}`)).sort((a, b) => (b.part.who === bot) - (a.part.who === bot) || a.part.id - b.part.id)) {
            const some = Math.min(over, stillNeeds(part));
            part.used = (part.used ?? 0) + some;
            over -= some;
        }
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
    open.sort((a, b) => (b.part.state === 'taken') - (a.part.state === 'taken') || a.part.id - b.part.id);
    const had = new Map(open.map(each => [each, draw(each, stillNeeds(each.part), own(each))])); // what somebody carries is for their own part first
    for (const each of open) had.set(each, had.get(each) + draw(each, stillNeeds(each.part) - had.get(each)));
    return new Map(open.map(each => [each.part, had.get(each) + (each.part.used ?? 0)]));
}
