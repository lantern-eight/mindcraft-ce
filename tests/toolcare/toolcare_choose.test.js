// SPDX-License-Identifier: CC0-1.0
// Tool care: which tool a walk digs with. Real items and blocks from the game's data, timed the way the
// pathfinder times a dig.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import itemFactory from 'prismarine-item';
import blockFactory from 'prismarine-block';
import registryFactory from 'prismarine-registry';
import { chooseDigTool, chooseForDig, isWorn, usesLeft, WORN_USES } from '../../src/agent/toolcare/choose.js';
import { installToolCare } from '../../src/agent/toolcare/install.js';
import { GAME_VERSION } from '../helpers/game_version.js';

const registry = registryFactory(GAME_VERSION);
const Item = itemFactory(registry);
const Block = blockFactory(registry);

const block = name => Block.fromStateId(registry.blocksByName[name].defaultState, 0);
function item(name, { used = 0, enchants = [] } = {}) {
    const made = new Item(registry.itemsByName[name].id, 1);
    if (used) made.durabilityUsed = used;
    if (enchants.length) made.enchants = enchants;
    return made;
}
const digTimeOf = (b, it) => b.digTime(it ? it.type : null, false, false, false, it?.enchants ?? [], {});
const choose = (name, items) => chooseDigTool(block(name), items, digTimeOf)?.name ?? null;

test('a tool with only its last few uses left is never chosen for a walk\'s digs', () => {
    const worn = item('iron_pickaxe', { used: 250 - 5 });
    assert.equal(usesLeft(worn), 5);
    assert.ok(isWorn(worn));
    assert.ok(!isWorn(item('iron_pickaxe', { used: 250 - WORN_USES - 20 })));
    assert.ok(!isWorn(item('cobblestone')), 'a block doesn\'t wear');
    // The worn iron pickaxe would be the fastest; the stone one is chosen.
    assert.equal(choose('stone', [worn, item('stone_pickaxe')]), 'stone_pickaxe');
    // With only the worn one, nothing that gets stone's drop may be used: the choice is one that doesn't, so a
    // route goes round the stone rather than dig it.
    const only = chooseDigTool(block('stone'), [worn, item('dirt')], digTimeOf);
    assert.equal(only?.name, 'dirt');
    assert.ok(!block('stone').canHarvest(only.type));
    // A big tool's last uses are a share of all of them.
    const netherite = item('netherite_pickaxe', { used: 2031 - 60 });
    assert.ok(isWorn(netherite), '60 uses left of 2031 is under 5%');
});

test('a plain tool digs before an enchanted one, unless it is more than twice as slow', () => {
    const silk = item('diamond_pickaxe', { enchants: [{ name: 'silk_touch', lvl: 1 }] });
    // Iron is a little slower than diamond on stone: the plain iron pickaxe is used, the Silk Touch one kept.
    assert.equal(choose('stone', [silk, item('iron_pickaxe')]), 'iron_pickaxe');
    // A wooden pickaxe is far slower than diamond on stone: the enchanted diamond one is used.
    assert.equal(choose('stone', [silk, item('wooden_pickaxe')]), 'diamond_pickaxe');
    // Obsidian takes a diamond pickaxe: an iron one would dig it and get nothing.
    const plainIron = item('iron_pickaxe');
    assert.equal(choose('obsidian', [plainIron, silk]), 'diamond_pickaxe');
    // A shovel for dirt, the plain one before one with Efficiency.
    const fast = item('iron_shovel', { enchants: [{ name: 'efficiency', lvl: 2 }] });
    assert.equal(choose('dirt', [fast, item('stone_shovel')]), 'stone_shovel');
    assert.equal(choose('dirt', []), null, 'nothing in the bag');
});

test('a cheap pickaxe digs what it can, and the dear one is kept for what needs it', () => {
    const bag = [item('iron_pickaxe'), item('stone_pickaxe'), item('diamond_pickaxe')];
    for (const name of ['stone', 'deepslate', 'coal_ore', 'iron_ore']) assert.equal(choose(name, bag), 'stone_pickaxe', name);
    for (const name of ['diamond_ore', 'gold_ore', 'deepslate_redstone_ore']) assert.equal(choose(name, bag), 'iron_pickaxe', name);
    assert.equal(choose('obsidian', bag), 'diamond_pickaxe');
    assert.equal(choose('stone', [item('iron_pickaxe'), item('wooden_pickaxe')]), 'iron_pickaxe', 'wood takes three times as long');
    assert.equal(choose('stone', [item('iron_pickaxe'), item('stone_pickaxe', { used: 125 })]), 'iron_pickaxe', 'a worn one is no choice');
});

test('a dig made in any case uses up a worn cheap pickaxe, keeps the iron one, and always gets one that does', () => {
    const pick = (name, items) => { const it = chooseForDig(block(name), items, digTimeOf); return it && `${it.name} ${usesLeft(it)}`; };
    const worn = item('stone_pickaxe', { used: 125 }), iron = item('iron_pickaxe'), spentIron = item('iron_pickaxe', { used: 245 });
    assert.equal(pick('stone', [iron, item('stone_pickaxe'), worn]), 'stone_pickaxe 6');
    assert.equal(pick('stone', [iron, worn]), 'stone_pickaxe 6');
    assert.equal(pick('stone', [iron, item('wooden_pickaxe')]), 'wooden_pickaxe 59', 'however slow');
    assert.equal(pick('stone', [item('diamond_pickaxe'), item('wooden_pickaxe')]), 'diamond_pickaxe 1561', 'which has uses in plenty');
    assert.equal(pick('diamond_ore', [worn, item('stone_pickaxe'), iron]), 'iron_pickaxe 250');
    // A bot that is shut in with its last tools digs out with them, the dearest last.
    assert.equal(pick('stone', [spentIron, worn]), 'stone_pickaxe 6');
    assert.equal(pick('stone', [spentIron, item('dirt')]), 'iron_pickaxe 5');
    assert.equal(pick('diamond_ore', [spentIron, item('stone_pickaxe')]), 'iron_pickaxe 5');
    // What takes no tool is no reason to use up one.
    assert.equal(pick('dirt', [worn, item('stone_shovel')]), 'stone_shovel 131');
});

test('a dig the bot is told to make takes the same tool in hand, but for ore with a Fortune pickaxe in the bag', async () => {
    const bot = new EventEmitter();
    const iron = item('iron_pickaxe'), stone = item('stone_pickaxe'), fortune = item('diamond_pickaxe', { enchants: [{ name: 'fortune', lvl: 3 }] });
    let bag = [iron, stone];
    const took = [];
    bot.inventory = { items: () => bag };
    bot.entity = { effects: {} };
    bot.equip = tool => { took.push(tool.name); return Promise.resolve(); };
    bot.tool = { equipForBlock: () => { took.push('fastest'); return Promise.resolve(); } };
    bot.pathfinder = { bestHarvestTool: () => null };
    installToolCare({ bot }, { config: { tool_care: true } });
    bot.emit('spawn');
    await bot.tool.equipForBlock(block('stone'));
    await bot.tool.equipForBlock(block('diamond_ore'));
    await bot.tool.equipForBlock(block('dirt')); // no shovel: the hand does as well
    bag = [stone, fortune];
    await bot.tool.equipForBlock(block('coal_ore'));
    await bot.tool.equipForBlock(block('stone'));
    assert.deepEqual(took, ['stone_pickaxe', 'iron_pickaxe', 'fastest', 'fastest', 'stone_pickaxe']);
});

test('tool care answers the pathfinder\'s question in its place, once the pathfinder is there', () => {
    const bot = new EventEmitter();
    const silk = item('diamond_pickaxe', { enchants: [{ name: 'silk_touch', lvl: 1 }] });
    const iron = item('iron_pickaxe');
    bot.inventory = { items: () => [silk, iron] };  // a new list each time, as mineflayer's is
    const stock = () => silk;
    // Off unless the setting is an outright true.
    const agent = { bot };
    assert.equal(installToolCare(agent, { config: {} }), null);
    assert.equal(installToolCare(agent, { config: { tool_care: true } }), true);
    // The pathfinder loads after the agent starts: the choice goes in at spawn.
    bot.pathfinder = { bestHarvestTool: stock };
    assert.equal(bot.pathfinder.bestHarvestTool, stock);
    bot.entity = { effects: {} };
    bot.emit('spawn');
    assert.equal(bot.pathfinder.bestHarvestTool(block('stone')).name, 'iron_pickaxe');
    // The answer is kept while the bag holds the same items, and worked out again when it changes.
    assert.equal(bot.pathfinder.bestHarvestTool(block('stone')), iron, 'the same items');
    bot.inventory = { items: () => [silk] };
    assert.equal(bot.pathfinder.bestHarvestTool(block('stone')).name, 'diamond_pickaxe');
});
