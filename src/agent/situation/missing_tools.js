// SPDX-License-Identifier: CC0-1.0
// Which of the two tools nobody goes without the bot has not got, something to dig with and something to fight with, and
// which of them its bag is enough for.
import { isLog, isPlanks, SHAPES } from '../storage/tool_kit.js';

const PICKAXE = /_pickaxe$/;
const WEAPON = /_(sword|axe|spear)$|^(bow|crossbow|trident|mace)$/;
const STONES = new Set(['cobblestone', 'cobbled_deepslate', 'blackstone']);

const sum = (bag, test) => Object.entries(bag).reduce((total, [name, count]) => total + (test(name) ? count : 0), 0);

/**
 * @param {Object<string, number>} bag - what the bot has, by name
 * @returns {{missing: string[], makes: string[], atTable: boolean}} `missing`: "pickaxe", "weapon". `makes`: what the bag is
 *   enough for, all of it together. `atTable`: only with a crafting table, which the bag has not got the wood for
 */
export function missingTools(bag) {
    const missing = [...(sum(bag, name => PICKAXE.test(name)) ? [] : ['pickaxe']), ...(sum(bag, name => WEAPON.test(name)) ? [] : ['weapon'])];
    const kinds = missing.map(what => (what === 'weapon' ? 'sword' : what));
    const have = { planks: sum(bag, isPlanks) + 4 * sum(bag, isLog), sticks: bag.stick ?? 0, stone: sum(bag, name => STONES.has(name)), table: bag.crafting_table > 0 };
    const makes = enoughFor(kinds, have);
    const atTable = !makes.length && !have.table;
    return { missing, makes: atTable ? enoughFor(kinds, { ...have, table: true }) : makes, atTable };
}

/** Of these kinds, in order, each that what is left is enough for, of stone where there is stone. */
function enoughFor(kinds, have) {
    const makes = [];
    for (const kind of kinds) {
        for (const material of ['stone', 'wooden']) {
            const left = spend(have, kind, material);
            if (left.stone < 0 || left.planks < 0) continue;
            makes.push(`${material} ${kind}`);
            have = left;
            break;
        }
    }
    return makes;
}

/** What is left after making one: its head, its sticks (four from two planks) and a crafting table (four planks). */
function spend(have, kind, material) {
    const [head, sticks] = SHAPES[kind], left = { ...have, table: true };
    left[material === 'stone' ? 'stone' : 'planks'] -= head;
    if (left.sticks < sticks) { left.planks -= 2; left.sticks += 4; }
    left.sticks -= sticks;
    if (!have.table) left.planks -= 4;
    return left;
}
