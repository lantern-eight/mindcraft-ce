// SPDX-License-Identifier: CC0-1.0
// Tool care: which tool a walk digs with. Real items and blocks from the game's data, timed the way the
// pathfinder times a dig.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import itemFactory from 'prismarine-item';
import blockFactory from 'prismarine-block';
import registryFactory from 'prismarine-registry';
import { chooseDigTool, isWorn, usesLeft, WORN_USES } from '../../src/agent/toolcare/choose.js';
import { careForTools, installToolCare } from '../../src/agent/toolcare/install.js';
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

test('tool care answers the pathfinder\'s question in its place, once the pathfinder is there', () => {
    const bot = new EventEmitter();
    const silk = item('diamond_pickaxe', { enchants: [{ name: 'silk_touch', lvl: 1 }] });
    const iron = item('iron_pickaxe');
    bot.inventory = { items: () => [silk, iron] };  // a new list each time, as mineflayer's is
    bot.entity = { effects: {} };
    const stock = () => silk;
    // Off unless the setting is an outright true.
    assert.equal(installToolCare({ bot }, { config: {} }), false);
    assert.equal(installToolCare({ bot }, { config: { tool_care: true } }), true);
    // The pathfinder loads after the agent starts: the choice goes in at spawn.
    bot.pathfinder = { bestHarvestTool: stock };
    assert.equal(bot.pathfinder.bestHarvestTool, stock);
    bot.emit('spawn');
    assert.equal(bot.pathfinder.bestHarvestTool(block('stone')).name, 'iron_pickaxe');
    assert.equal(careForTools(bot), false, 'and only once');
    // The answer is kept while the bag holds the same items, and worked out again when it changes.
    assert.equal(bot.pathfinder.bestHarvestTool(block('stone')), iron, 'the same items');
    bot.inventory = { items: () => [silk] };
    assert.equal(bot.pathfinder.bestHarvestTool(block('stone')).name, 'diamond_pickaxe');
});
