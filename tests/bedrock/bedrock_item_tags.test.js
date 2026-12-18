// SPDX-License-Identifier: CC0-1.0
// What a tag in a Bedrock recipe means (src/agent/bedrock/item_tags.js): the items of each tag, found among
// the names a registry holds, and whether an item fits a tag.
import test from 'node:test';
import assert from 'node:assert/strict';
import { itemTagsFor, fitsTag } from '../../src/agent/bedrock/item_tags.js';

const registryOf = names => ({ itemsArray: names.map((name, id) => ({ name, id })) });
const NAMES = ['oak_planks', 'bamboo_planks', 'crimson_planks', 'oak_slab', 'bamboo_slab', 'bamboo_mosaic_slab', 'crimson_slab', 'stone_slab',
    'wooden_slab', 'oak_log', 'stripped_oak_log', 'oak_wood', 'crimson_stem', 'stripped_warped_hyphae', 'white_wool', 'white_carpet',
    'cobblestone', 'cobbled_deepslate', 'blackstone', 'stone', 'coal', 'charcoal', 'coal_ore', 'egg', 'brown_egg', 'turtle_egg', 'leather_leggings',
    'soul_sand', 'soul_soil', 'red_mushroom', 'brown_mushroom', 'iron_nugget', 'gold_nugget'];

test('a tag named for no item has the items it means', () => {
    const tags = itemTagsFor(registryOf(NAMES));
    assert.deepEqual(tags['minecraft:stone_tool_materials'], ['cobblestone', 'cobbled_deepslate', 'blackstone']);
    assert.deepEqual(tags['minecraft:stone_crafting_materials'], ['cobblestone', 'cobbled_deepslate', 'blackstone']);
    assert.deepEqual(tags['minecraft:soul_fire_base_blocks'], ['soul_sand', 'soul_soil']);
    assert.deepEqual(tags['minecraft:mushrooms_for_stew'], ['brown_mushroom', 'red_mushroom']);
    assert.deepEqual(tags.stone_tool_materials, tags['minecraft:stone_tool_materials'], 'a tag is found with or without its namespace');
});

test('a tag that is a family of names takes in every item of the family the registry has', () => {
    const tags = itemTagsFor(registryOf(NAMES));
    assert.deepEqual(tags['minecraft:planks'], ['oak_planks', 'bamboo_planks', 'crimson_planks']);
    assert.deepEqual(tags['minecraft:wooden_slabs'], ['oak_slab', 'bamboo_slab', 'crimson_slab'], 'the slab of each wood there are planks of, and no other');
    assert.deepEqual(tags['minecraft:logs'], ['oak_log', 'stripped_oak_log', 'oak_wood', 'crimson_stem', 'stripped_warped_hyphae']);
    assert.deepEqual(tags['minecraft:logs_that_burn'], ['oak_log', 'stripped_oak_log', 'oak_wood'], 'the nether\'s wood does not burn');
    assert.deepEqual(tags['minecraft:wool'], ['white_wool']);
});

test('a tag has only the items the registry has', () => {
    const tags = itemTagsFor(registryOf(NAMES));
    assert.deepEqual(tags['minecraft:metal_nuggets'], ['iron_nugget', 'gold_nugget'], 'a nugget this version lacks is left out');
    assert.deepEqual(tags['minecraft:egg'], ['egg', 'brown_egg']);
    assert.deepEqual(itemTagsFor({})['minecraft:planks'], []);
});

test('an item fits a listed tag only by being in its list', () => {
    const registry = registryOf(NAMES);
    registry.itemTags = itemTagsFor(registry);
    const fits = tag => NAMES.filter(fitsTag(registry, tag));
    assert.deepEqual(fits('minecraft:egg'), ['egg', 'brown_egg'], 'not a turtle\'s egg, and not leggings');
    assert.deepEqual(fits('minecraft:coals'), ['coal', 'charcoal'], 'not the ore');
    assert.deepEqual(fits('stone_tool_materials'), ['cobblestone', 'cobbled_deepslate', 'blackstone']);
});

test('a tag with no list is matched by its word, as it always was', () => {
    const registry = registryOf(NAMES);
    registry.itemTags = itemTagsFor(registry);
    assert.deepEqual(NAMES.filter(fitsTag(registry, 'minecraft:carpets')), ['white_carpet']);
    assert.deepEqual(NAMES.filter(fitsTag(registryOf(NAMES), 'minecraft:planks')), ['oak_planks', 'bamboo_planks', 'crimson_planks'], 'and so is every tag of a registry without lists');
    assert.equal(fitsTag(registry, 'minecraft:carpets')(undefined), false);
});
