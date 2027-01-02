// SPDX-License-Identifier: CC0-1.0
// What the game data lists as food and nobody can eat: since 1.21.11 a bucket with a fish in it is there, and who uses one
// lets the fish out. The bot's own meals (agent.js) leave these alone, and `foodsOf` of both editions has none of them.
export const NO_FOOD = ['cod_bucket', 'salmon_bucket', 'pufferfish_bucket', 'tropical_fish_bucket'];

const tables = new WeakMap(); // the game data's own table -> what is read of it
/** The game data's food table, by item name, without those. */
export function foodTable(foodsByName) {
    if (!foodsByName) return {};
    if (!tables.has(foodsByName)) tables.set(foodsByName, Object.fromEntries(Object.entries(foodsByName).filter(([name]) => !NO_FOOD.includes(name))));
    return tables.get(foodsByName);
}
