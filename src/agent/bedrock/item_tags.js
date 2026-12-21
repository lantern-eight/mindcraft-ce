// SPDX-License-Identifier: CC0-1.0
// Which items a Bedrock recipe means by a tag.
//
// Most of a Bedrock server's recipes name their ingredients. A few ask for a kind of thing by a tag: "any
// planks", "any stone a tool is made of". The server sends its recipes when the bot joins. It does not send
// what belongs to a tag, and the installed game data has no list of it either. So the adapter, and the recipe
// shapes made from its answers (java_shapes.js), took a tag's items to be those with the tag's word in their
// name. That finds planks for `planks`. It finds nothing for `stone_tool_materials`, so a bot holding
// cobblestone could make no stone tool and no furnace, and it finds leggings for `egg`.
//
// Here are the tags a server's recipes ask for, each with the items it means. Those that are a family of
// names (planks, logs, wool, the slab of each wood) are picked out of the item names the bot's registry holds,
// so a wood the game adds later is taken in with the others. A tag that is not here is matched by its word,
// as before.
//
// The list is put on the bot's registry as `itemTags`, where the adapter's crafting looks for one, so that
// the adapter and java_shapes.js agree on what the bot holds for a recipe.

const STONES = ['cobblestone', 'cobbled_deepslate', 'blackstone'];
const NETHER_WOODS = /^(stripped_)?(crimson|warped)_/;
const ending = pattern => names => names.filter(name => pattern.test(name));
/** The woods there are planks of: `oak`, `bamboo`, and whatever else the registry has. */
const woods = names => names.filter(name => name.endsWith('_planks')).map(name => name.slice(0, -'_planks'.length));

// Each tag, without its `minecraft:`, and how its items are found among every item name.
const MEMBERS = {
    planks: ending(/_planks$/),
    logs: ending(/_(log|wood|stem|hyphae)$/),
    logs_that_burn: names => ending(/_(log|wood)$/)(names).filter(name => !NETHER_WOODS.test(name)),
    wooden_slabs: names => woods(names).map(wood => `${wood}_slab`).filter(slab => names.includes(slab)),
    wool: ending(/_wool$/),
    coals: () => ['coal', 'charcoal'],
    egg: () => ['egg', 'blue_egg', 'brown_egg'],
    stone_tool_materials: () => STONES,
    stone_crafting_materials: () => STONES,
    soul_fire_base_blocks: () => ['soul_sand', 'soul_soil'],
    mushrooms_for_stew: () => ['brown_mushroom', 'red_mushroom'],
    metal_nuggets: () => ['iron_nugget', 'gold_nugget', 'copper_nugget'],
};

const bare = tag => String(tag).replace(/^minecraft:/, '');

/**
 * The item tags of a registry: each tag's name, with and without `minecraft:`, and the names of the items
 * it means that this registry has.
 * @param {{itemsArray?: {name: string}[]}} registry
 * @returns {Object<string, string[]>}
 */
export function itemTagsFor(registry) {
    const names = (registry?.itemsArray ?? []).map(item => item.name);
    const tags = {};
    for (const [tag, find] of Object.entries(MEMBERS)) {
        const members = find(names).filter(name => names.includes(name));
        tags[tag] = members;
        tags[`minecraft:${tag}`] = members;
    }
    return tags;
}

/**
 * Whether an item's name fits a tag: by the registry's list of the tag when it has one, and otherwise by the
 * tag's word being in the name.
 * @param {{itemTags?: Object<string, string[]>}} registry
 * @param {string} tag
 * @returns {(name: string) => boolean}
 */
export function fitsTag(registry, tag) {
    const members = registry?.itemTags?.[tag] ?? registry?.itemTags?.[bare(tag)];
    if (Array.isArray(members)) return name => members.includes(name);
    const word = bare(tag).replace(/s$/, '');
    return name => typeof name === 'string' && name.includes(word);
}
