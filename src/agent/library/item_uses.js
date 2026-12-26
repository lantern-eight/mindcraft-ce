// SPDX-License-Identifier: CC0-1.0
// What an item is good for, for !getItemUses: what it is crafted into, by the recipes of the game in play, what a
// furnace makes of it, and how much it smelts as fuel. Facts of the game, not of the world: nothing is looked for.
import { editionOf } from '../edition/index.js';
import { fuelPer, kindName, kindsFor, productOf } from './furnace_recipes.js';

/** Up to this many recipes are told with what goes into them; more are told by name. */
const IN_FULL = 8;
/** The most things made that are named. */
const MOST = 40;

/**
 * @param {object} bot
 * @param {string} item - its name, one the game has
 * @returns {string} the words for the model
 */
export function usesOf(bot, item) {
    const edition = editionOf(bot.registry);
    // One recipe for each thing made: the one that takes the fewest of this item.
    const byProduct = new Map();
    for (const recipe of edition.recipesTaking(bot, item)) {
        const known = byProduct.get(recipe.makes);
        if (!known || recipe.needs < known.needs) byProduct.set(recipe.makes, recipe);
    }
    const lines = [];
    const recipes = [...byProduct.values()];
    if (recipes.length && recipes.length <= IN_FULL) lines.push('- Crafted into:', ...recipes.map(recipe => `  - ${inFull(item, recipe)}`));
    else if (recipes.length) {
        const names = recipes.map(recipe => recipe.makes).sort();
        const more = names.length - MOST;
        lines.push(`- Crafted into ${names.length} things: ${names.slice(0, MOST).join(', ')}${more > 0 ? `, and ${more} more` : ''}. !getCraftingPlan tells what each takes.`);
    }
    const product = productOf(item, { edition: edition.name });
    if (product) lines.push(`- Smelted into: ${product}, one for each, in a ${kindsFor(item, { edition: edition.name }).map(kindName).join(' or a ')}.`);
    const fuel = fuelPer(item);
    if (fuel) lines.push(`- As fuel: one smelts ${fuel} item${fuel === 1 ? '' : 's'}.`);
    if (!lines.length) return `No crafting recipe takes ${item}, and nothing is known here of smelting or burning it.`;
    return [`USES OF ${item}`, ...lines].join('\n');
}

const inFull = (item, { makes, count, needs, others }) =>
    `${count} ${makes} from ${[{ name: item, count: needs }, ...others].map(each => `${each.count} ${each.name}`).join(' + ')}`;
