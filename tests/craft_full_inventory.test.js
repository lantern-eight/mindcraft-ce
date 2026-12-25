// SPDX-License-Identifier: CC0-1.0
// A craft needs room for what it makes. With none, craftRecipe says so and uses nothing up. Room is an empty
// slot, the slot the ingredients leave empty, or a stack of the same item that isn't full.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import PrismarineRecipe from 'prismarine-recipe';
import rootSettings from '../settings.js';
import { setSettings } from '../src/agent/settings.js';
import { GAME_VERSION } from './helpers/game_version.js';

// craftRecipe reads recipes from mcdata.js, which loads its game data when a bot logs in. A bot pointed at
// a closed port never connects; telling it that it logged in loads the data all the same.
setSettings({ ...rootSettings, minecraft_version: GAME_VERSION, minecraft_edition: 'java', host: '127.0.0.1', port: 1, auth: 'offline' });
const mc = await import('../src/utils/mcdata.js');
const gameData = mc.initBot('GameData');
gameData.on('error', () => {});
gameData.emit('login');
gameData.end();
const { craftRecipe } = await import('../src/agent/library/skills.js');

/**
 * A bot whose 36 slots hold `stacks` ([name, count] each) and swords in the rest, less `free` of them. A craft
 * takes its ingredients from the first stacks that have them and puts what it makes where there is room, or
 * throws it on the ground.
 */
function crafter(stacks, { free = 0 } = {}) {
    const { Recipe } = PrismarineRecipe(GAME_VERSION);
    const item = (name, count) => ({ name, count, type: mc.getItemId(name), stackSize: name.endsWith('_sword') ? 1 : 64 });
    let held = [...stacks.map(([name, count]) => item(name, count)), ...Array(36 - free - stacks.length).fill(null).map(() => item('wooden_sword', 1))];
    const dropped = [];
    const count = name => held.filter(stack => stack.name === name).reduce((sum, stack) => sum + stack.count, 0);
    const bot = {
        output: '', interrupt_code: false,
        entity: { position: new Vec3(0, 64, 0) },
        inventory: { get slots() { return [...Array(9).fill(null), ...held]; }, items: () => held },
        recipesFor: (itemId, meta, _count, table) => Recipe.find(itemId, meta).filter(recipe =>
            (!recipe.requiresTable || table) && recipe.delta.every(d => count(mc.getItemName(d.id)) + d.count >= 0)),
        craft: recipe => {
            for (const { id, count: change } of recipe.delta) {
                const name = mc.getItemName(id);
                for (let left = -change; left > 0; left--) {
                    const stack = held.find(stack => stack.name === name);
                    if (--stack.count === 0) held = held.filter(other => other !== stack);
                }
                for (let left = change; left > 0; left--) {
                    const stack = held.find(stack => stack.name === name && stack.count < stack.stackSize);
                    if (stack) stack.count++;
                    else if (held.length < 36) held.push(item(name, 1));
                    else dropped.push(name);
                }
            }
            return Promise.resolve();
        },
        _syncWindow: async () => {},
        armorManager: { equipAll: async () => {} },
    };
    return { bot, count, dropped };
}

test('with no room for what it makes, a craft is not made, and the bot says why', async () => {
    const { bot, count, dropped } = crafter([['oak_log', 2]]);
    assert.equal(await craftRecipe(bot, 'oak_planks', 1), false);
    assert.match(bot.output, /Crafting oak_planks failed: there is no room in the inventory/);
    assert.equal(count('oak_log'), 2);
    assert.deepEqual(dropped, []);
});

test('the slot the ingredients leave empty is room', async () => {
    const { bot, count, dropped } = crafter([['oak_log', 1]]);
    assert.equal(await craftRecipe(bot, 'oak_planks', 1), true, bot.output);
    assert.equal(count('oak_planks'), 4);
    assert.deepEqual(dropped, []);
});

test('stacks of the same item are room for as many as they still take', async () => {
    const { bot, count, dropped } = crafter([['oak_log', 5], ['oak_planks', 58]]);
    assert.equal(await craftRecipe(bot, 'oak_planks', 3), false);
    assert.equal(count('oak_planks'), 62, 'one craft fits, the second has room for two of its four');
    assert.equal(count('oak_log'), 4);
    assert.match(bot.output, /no room in the inventory.*You have 62 oak_planks/);
    assert.deepEqual(dropped, []);
});

test('with no room for a crafting table of its own, the bot says that too', async () => {
    const { bot, count, dropped } = crafter([['oak_planks', 20]]);
    bot.findBlocks = () => [];
    bot.blockAt = () => null;
    assert.equal(await craftRecipe(bot, 'chest', 1), false);
    assert.match(bot.output, /no room in the inventory for a crafting table/);
    assert.equal(count('oak_planks'), 20);
    assert.deepEqual(dropped, []);
});
