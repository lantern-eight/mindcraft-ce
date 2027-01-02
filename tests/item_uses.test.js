// SPDX-License-Identifier: CC0-1.0
// What the game's own data says an item is good for (!getItemUses), and a crafting plan that says what to smelt.
import test from 'node:test';
import assert from 'node:assert/strict';
import prismarineRegistry from 'prismarine-registry';
import { usesOf } from '../src/agent/library/item_uses.js';
import { getCommand } from '../src/agent/commands/index.js';
import { itemTagsFor } from '../src/agent/bedrock/item_tags.js';
import { madeBySmelting } from '../src/agent/library/furnace_recipes.js';
import '../src/agent/bedrock/edition.js';
import { getDetailedCraftingPlan } from '../src/utils/mcdata.js';
import { GAME_VERSION } from './helpers/game_version.js';
import { loadGameData } from './helpers/game_data.js';

const java = { registry: prismarineRegistry(GAME_VERSION) };

/** A Bedrock bot whose server sent these recipes. */
function bedrock(recipes) {
    const names = ['stick', 'oak_planks', 'birch_planks', 'torch', 'coal', 'charcoal', 'crafting_table', 'clay', 'hardened_clay'];
    const itemsArray = names.map((name, i) => ({ id: i + 1, name }));
    const registry = { version: { type: 'bedrock' }, itemsArray, items: Object.fromEntries(itemsArray.map(item => [item.id, item])) };
    registry.itemTags = itemTagsFor(registry);
    const id = name => names.indexOf(name) + 1;
    return { registry, craftingRecipes: recipes.map(([makes, count, ...ingredients]) => ({ result: { type: id(makes), count }, ingredients })) };
}

test('an item in a few recipes is told what each makes and takes', () => {
    const text = usesOf(java, 'coal');
    assert.match(text, /^USES OF coal\n- Crafted into:\n/);
    assert.match(text, /\n {2}- 4 torch from 1 coal \+ 1 stick(\n|$)/);
    assert.match(text, /\n {2}- 1 coal_block from 9 coal(\n|$)/);
    assert.match(text, /\n- As fuel: one smelts 8 items\.$/);
});

test('an item in many recipes is told what it makes by name, no more than so many', () => {
    const text = usesOf(java, 'iron_ingot');
    assert.match(text, /- Crafted into \d+ things: .*\biron_pickaxe\b.*, .*!getCraftingPlan/);
    for (const item of ['stick', 'iron_ingot', 'oak_planks', 'redstone', 'paper']) assert.ok(usesOf(java, item).length < 1500, `${item}: ${usesOf(java, item).length}`);
});

test('what a furnace makes of an item, and which furnace', () => {
    assert.match(usesOf(java, 'raw_iron'), /- Smelted into: iron_ingot, one for each, in a blast furnace or a furnace\./);
    assert.match(usesOf(java, 'beef'), /- Smelted into: cooked_beef, one for each, in a smoker or a furnace\./);
    assert.match(usesOf(java, 'oak_log'), /- Smelted into: charcoal.*\n- As fuel: one smelts 1\.5 items\.$/);
    assert.equal(usesOf(java, 'bedrock'), 'No crafting recipe takes bedrock, and nothing is known here of smelting or burning it.');
});

test('on Bedrock the recipes are the server\'s own, a kind of thing named by its tag', () => {
    const bot = bedrock([
        ['torch', 4, { name: 'coal', count: 1 }, { name: 'stick', count: 1 }],
        ['stick', 4, { tag: 'minecraft:planks', count: 1 }, { tag: 'minecraft:planks', count: 1 }],
        ['crafting_table', 1, { tag: 'minecraft:planks', count: 4 }],
        ['torch', 4, { tag: 'minecraft:coals', count: 1 }, { name: 'stick', count: 1 }],
    ]);
    assert.equal(usesOf(bot, 'birch_planks'), 'USES OF birch_planks\n- Crafted into:\n  - 4 stick from 2 birch_planks\n  - 1 crafting_table from 4 birch_planks\n- As fuel: one smelts 1.5 items.');
    assert.match(usesOf(bot, 'stick'), /4 torch from 1 stick \+ 1 coal\n?$/);
    assert.match(usesOf(bot, 'charcoal'), /4 torch from 1 charcoal \+ 1 stick/);
    assert.match(usesOf(bot, 'clay'), /Smelted into: hardened_clay/, 'by Bedrock\'s name');
});

test('the command answers a question: it is no action', async () => {
    const command = getCommand('!getItemUses');
    assert.equal(command.params.item_name.type, 'ItemName');
    assert.match(await command.perform({ bot: java }, 'coal'), /USES OF coal/);
});

test('a crafting plan goes on through the furnace', async () => {
    await loadGameData();
    const plan = getDetailedCraftingPlan('iron_pickaxe', 1, { stick: 2 });
    assert.match(plan, /\n- 3 iron_ingot: smelt raw_iron, iron_ore or deepslate_iron_ore, one for each\n/);
    assert.match(plan, /Craft 3 iron_ingot \+ 2 stick -> 1 iron_pickaxe/);
    assert.match(getDetailedCraftingPlan('iron_pickaxe', 1, { stick: 2, raw_iron: 5, dirt: 3 }), /one for each \(you have 5 raw_iron\)\n/);
    assert.equal(getDetailedCraftingPlan('iron_ingot', 4, { iron_ingot: 1, raw_iron: 2 }),
        'iron_ingot comes out of a furnace. For 3 more, smelt raw_iron, iron_ore or deepslate_iron_ore, one for each (you have 2 raw_iron).');
    assert.match(getDetailedCraftingPlan('smooth_stone', 1, {}), /smelt stone, one for each \(stone is had by smelting cobblestone\)\.$/);
    assert.match(getDetailedCraftingPlan('charcoal', 1, { birch_log: 2 }), /smelt any log, one for each \(you have 2 birch_log\)\.$/);
});

test('a crafting plan that lacks something says which chests hold some of it, or the thing itself', async () => {
    await loadGameData();
    const asked = [], elsewhere = names => { asked.push(names); return ' You remember some at 1, 2, 3.'; };
    assert.match(getDetailedCraftingPlan('iron_pickaxe', 1, { stick: 2 }, { elsewhere }), /one for each\nYou remember some at 1, 2, 3\.\n\nOnce you have these items/);
    assert.match(getDetailedCraftingPlan('iron_ingot', 1, {}, { elsewhere }), /one for each\. You remember some at 1, 2, 3\.$/);
    assert.equal(getDetailedCraftingPlan('coal', 2, {}, { elsewhere }), 'coal is a base item, you need to find 2 more in the world. You remember some at 1, 2, 3.');
    assert.deepEqual(asked, [['iron_pickaxe', 'iron_ingot'], ['iron_ingot'], ['coal']]);
    assert.doesNotMatch(getDetailedCraftingPlan('iron_pickaxe', 1, { stick: 2, iron_ingot: 3 }, { elsewhere }), /You remember/, 'with all of it in the bag there is nothing to look for');
});

test('what is mined, and what no furnace makes, is a base item as before', async () => {
    await loadGameData();
    for (const item of ['coal', 'diamond', 'raw_iron', 'redstone', 'oak_log'])
        assert.equal(getDetailedCraftingPlan(item, 2, {}), `${item} is a base item, you need to find 2 more in the world`);
    assert.deepEqual(madeBySmelting('netherbrick'), ['netherrack'], 'by Bedrock\'s name as well');
    assert.deepEqual(madeBySmelting('netherite_scrap'), ['ancient_debris']);
});
