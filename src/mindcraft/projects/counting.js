// SPDX-License-Identifier: CC0-1.0
// How much there is for each part of the shared project list that is an amount of an item. What lies in one bag or chest
// counts once: two parts of 150 stone each are not both full with 150 there.
//
// What the bots used up of an item, a bed made of the wool or a meal of the beef, stays counted for the part it was for
// (`used`): it was there. What was lost is counted no more. What was used by setting it up, a bed for the night or a wall,
// can be taken along again and is in a bag then. So a part keeps where such things of it stand (`laid`), and one of them that
// somebody has in the bag is no longer among the used ones.
//
// A finished part keeps what it was finished with (`kept`), until that is used up or handed over: so long it is not there
// for another part of the same item.

const MOST_LAID = 500; // places a part keeps, the latest ones: of a big building little is taken along again

/** How many of its item a part is short of, beside those that were used up for it. */
export const stillNeeds = part => Math.max(0, part.count - (part.used ?? 0));

/**
 * @param {{part: object, reach: Set<string>}[]} parts - the parts of one item, each with the stores its project may count
 * @param {Map<string, number>} stores - how much of the item is in each: `bag:<bot>`, `chest:<place>`
 * @param {Map<string, number>} before - the same, when it was last counted
 * @param {{bot: string, amount: number, cells: string[]}[]} [used] - how many each bot used since then, and where some of those stand
 * @param {string[]} [up] - from where somebody has one in the bag since then
 * @returns {Map<object, number>} how much there is for each part that is not finished, and no more than it asks for
 */
export function countParts(parts, stores, before, used = [], up = []) {
    let gone = -[...stores].reduce((sum, [store, amount]) => sum + (before.has(store) || store.startsWith('chest:') ? amount : 0), 0);
    for (const [store, amount] of before) if (stores.has(store)) gone += amount;
    const done = parts.filter(({ part }) => part.state === 'done'), open = parts.filter(({ part }) => part.state !== 'done');
    const spent = used.map(one => ({ ...one, cells: [...one.cells] }));
    /** Up to so many of what was used were a part's, those with a place first. */
    const spend = (part, most, from) => {
        let need = most;
        for (const one of from) {
            const some = Math.min(one.amount, need);
            one.amount -= some;
            need -= some;
            part.laid = [...(part.laid ?? []), ...one.cells.splice(0, some)].slice(-MOST_LAID);
        }
        part.used = (part.used ?? 0) + most - need;
    };
    for (const { part } of done) {
        const some = Math.min(part.kept ?? 0, Math.max(gone, 0));
        part.kept = (part.kept ?? 0) - some;
        gone -= some;
        spend(part, some, spent);
    }
    for (const one of spent) {
        const its = open.filter(({ reach }) => reach.has(`bag:${one.bot}`)).sort((a, b) => (b.part.who === one.bot) - (a.part.who === one.bot) || a.part.id - b.part.id);
        for (const { part } of its) spend(part, stillNeeds(part), [one]);
    }
    for (const cell of up) {
        const part = parts.find(({ part: { laid } }) => laid?.includes(cell))?.part;
        if (!part) continue;
        part.laid.splice(part.laid.indexOf(cell), 1);
        part.used--;
        if (part.state === 'done') part.kept = (part.kept ?? 0) + 1;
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
