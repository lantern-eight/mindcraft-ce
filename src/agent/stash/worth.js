// SPDX-License-Identifier: CC0-1.0
// What of the bag is worth a trip to a chest, and what the work in hand still needs of it. Decisions only: no game here.
//
// A player who has found diamonds puts them away before anything else can happen to them, and lets iron add up first. What
// they are about to use they keep, or they would be back at the chest for it a minute later.

/** What counts as valuable, by family: raw, ore, ingots and blocks of a metal are one. `kind` is the limit it goes by. */
const FAMILIES = [
    { family: 'diamond', many: 'diamonds', kind: 'gems', test: /^(diamond|(deepslate_)?diamond_ore)$/, block: 'diamond_block', words: /\bdiamonds?\b/ },
    { family: 'emerald', many: 'emeralds', kind: 'gems', test: /^(emerald|(deepslate_)?emerald_ore)$/, block: 'emerald_block', words: /\bemeralds?\b/ },
    { family: 'netherite', many: 'netherite', kind: 'gems', test: /^(ancient_debris|netherite_scrap|netherite_ingot)$/, block: 'netherite_block', words: /\b(netherite|ancient debris)\b/ },
    { family: 'gold', many: 'gold', kind: 'metals', test: /^(raw_gold|gold_ingot|(deepslate_)?gold_ore)$/, block: /^(raw_)?gold_block$/, words: /\bgold(en)?\b/ },
    { family: 'iron', many: 'iron', kind: 'metals', test: /^(raw_iron|iron_ingot|(deepslate_)?iron_ore)$/, block: /^(raw_)?iron_block$/, words: /\birons?\b/ },
    { family: 'lapis', many: 'lapis', kind: 'dusts', test: /^(lapis_lazuli|(deepslate_)?lapis_ore)$/, block: 'lapis_block', words: /\b(lapis|enchant\w*)\b/ },
    { family: 'redstone', many: 'redstone', kind: 'dusts', test: /^(redstone|(deepslate_)?redstone_ore)$/, block: 'redstone_block', words: /\bredstone\b/ },
];
const GEAR = /^(armou?r|tools?|gear|equipment|set)$/;
const USES = /\b(craft|make|build|smelt|enchant|repair|upgrade|trade|buy|pay|give|bring|deliver|hand|use)/;
const BLOCK = 9;

/** The ores whose vein is mined to the end before its gems are put away. */
export const GEM_ORES = Object.freeze(['diamond_ore', 'deepslate_diamond_ore', 'emerald_ore', 'deepslate_emerald_ore', 'ancient_debris']);

/** The family an item belongs to and how many of it one is worth, or null for what is no valuable. */
export function valueOf(name) {
    for (const entry of FAMILIES) {
        if (entry.test.test(name)) return { family: entry.family, kind: entry.kind, each: 1 };
        if (typeof entry.block === 'string' ? entry.block === name : entry.block.test(name)) return { family: entry.family, kind: entry.kind, each: BLOCK };
    }
    return null;
}

/** How many of each family a bag holds. */
export function countFamilies(bag) {
    const out = {};
    for (const [name, count] of Object.entries(bag)) {
        const value = valueOf(name);
        if (value) out[value.family] = (out[value.family] ?? 0) + count * value.each;
    }
    return out;
}

/** "5 diamonds and 12 iron". */
export function inWords(counts) {
    const parts = Object.entries(counts).map(([family, n]) => `${n} ${n === 1 ? family : FAMILIES.find(entry => entry.family === family).many}`);
    return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/**
 * What is worth putting away now.
 * @param {Object<string, number>} bag - counts by item
 * @param {{gems: number, metals: number, dusts: number}} limits - from how many on each kind is worth it
 * @param {Object<string, number>} [held] - how many of a family stay for the work in hand
 * @param {(kind: string) => boolean} [of] - only these kinds
 * @returns {{counts: Object<string, number>, items: {name: string, count: number}[]}|null}
 */
export function worthStoring(bag, limits, held = {}, of = () => true) {
    const counts = {}, items = [];
    for (const [family, total] of Object.entries(countFamilies(bag))) {
        const { kind } = FAMILIES.find(entry => entry.family === family);
        let spare = total - (held[family] ?? 0);
        if (!of(kind) || spare < limits[kind] || spare <= 0) continue;
        counts[family] = 0;
        // Ingots are what gets used, so they are what stays of a metal that partly stays.
        const names = Object.keys(bag).filter(name => valueOf(name)?.family === family).sort((a, b) => /_ingot$/.test(a) - /_ingot$/.test(b));
        for (const name of names) {
            const { each } = valueOf(name), n = Math.min(bag[name], Math.floor(spare / each));
            if (n <= 0) continue;
            items.push({ name, count: n });
            spare -= n * each;
            counts[family] += n * each;
        }
        if (!counts[family]) delete counts[family];
    }
    return items.length ? { counts, items } : null;
}

const plain = text => String(text ?? '').toLowerCase().replace(/minecraft:/g, '').replace(/_/g, ' ');

/** The items a text names ("two iron pickaxes" names iron_pickaxe), with how many when a number stands before them. */
export function itemsNamed(text, isItem) {
    const found = {}, rest = [];
    for (const clause of plain(text).split(/[.,;:\n()]+/)) {
        const words = clause.split(/[^a-z0-9]+/).filter(Boolean);
        const left = [];
        for (let i = 0; i < words.length;) {
            let taken = 0;
            for (let n = Math.min(4, words.length - i); n > 0 && !taken; n--) {
                const name = words.slice(i, i + n).join('_');
                const item = [name, name.replace(/s$/, ''), name.replace(/es$/, '')].find(isItem);
                if (!item) continue;
                taken = n;
                const before = /^\d+$/.test(words[i - 1] ?? '') ? Number(words[i - 1]) : 1;
                if (valueOf(item)) left.push(...words.slice(i, i + n));
                found[item] = Math.max(found[item] ?? 0, before);
            }
            if (!taken) left.push(words[i]);
            i += taken || 1;
        }
        rest.push(left.join(' '));
    }
    return { found, rest };
}

/**
 * How many of each family the work in hand still needs, and so stay in the bag.
 * @param {object} work
 * @param {string} work.job - the job in hand, in its own words
 * @param {string} [work.goals] - the next step of each goal
 * @param {boolean} [work.forPlayer] - a player asked for the job: what it is about is for them
 * @param {object} game
 * @param {Object<string, number>} game.have - counts by item, what is worn included
 * @param {(name: string) => boolean} game.isItem
 * @param {(name: string) => Object<string, number>|null} game.ingredientsOf - what one of an item is made of
 * @returns {Object<string, number>} Infinity for all of it
 */
export function heldBack({ job = '', goals = '', forPlayer = false }, { have, isItem, ingredientsOf }) {
    const held = {}, carried = countFamilies(have);
    const hold = (family, n) => { held[family] = Math.max(held[family] ?? 0, n); };
    const needsOf = text => {
        const { found, rest } = itemsNamed(text, isItem), needs = [];
        for (const [name, n] of Object.entries(found)) {
            const short = n - (have[name] ?? 0);
            if (!valueOf(name) && short > 0) needs.push(countFamilies(scaled(ingredientsOf(name) ?? {}, short)));
        }
        return { needs, rest };
    };

    const now = needsOf(job), summed = {};
    for (const need of now.needs) for (const [family, n] of Object.entries(need)) summed[family] = (summed[family] ?? 0) + n;
    for (const [family, n] of Object.entries(summed)) hold(family, n);
    for (const clause of now.rest) for (const { family, words } of FAMILIES)
        if (words.test(clause) && (forPlayer || USES.test(clause) || gearOf(clause, words))) hold(family, Infinity);

    // A goal's piece may be days off. Metal for it is kept, since the ingots go into something soon; a gem only when the
    // piece can be made with what is there, or the one thing worth keeping safe would be carried about until then.
    const later = needsOf(goals);
    for (const need of later.needs) for (const [family, n] of Object.entries(need))
        if (FAMILIES.find(entry => entry.family === family).kind !== 'gems' || (carried[family] ?? 0) >= n) hold(family, n);
    return held;
}
const scaled = (counts, times) => Object.fromEntries(Object.entries(counts).map(([name, n]) => [name, n * times]));
function gearOf(clause, words) {
    const all = clause.split(' ');
    return all.some((word, i) => GEAR.test(word) && words.test(all[i - 1] ?? ''));
}
