// SPDX-License-Identifier: CC0-1.0
// One use of the hand at a time (src/agent/hand.js): a meal and a raised shield never cut each other short.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { takeHand, itemInUse } from '../../src/agent/hand.js';
import { shareEating } from '../../src/agent/reflexes/shield.js';
import { bedrockEater } from '../../src/agent/bedrock/eating.js';
import { attach } from '../helpers/attach.js';

test('the hand has one use at a time, and nobody takes it from another', () => {
    const bot = {};
    assert.equal(itemInUse(bot), null);
    const shield = takeHand(bot, 'shield');
    assert.equal(typeof shield, 'function');
    const again = takeHand(bot, 'shield');
    assert.equal(typeof again, 'function', 'taking it again for the same use is fine');
    assert.equal(takeHand(bot, 'eat'), null, 'a meal waits for the shield');
    shield();
    again();
    assert.equal(itemInUse(bot), null, 'each take is given back by its own release');
    const meal = takeHand(bot, 'eat');
    assert.equal(itemInUse(bot), 'eat');
    assert.equal(takeHand(bot, 'shield'), null, 'the shield waits for the meal');
    meal();
});

test('a meal by the Java plugin takes the hand, and is passed up while the shield has it', async () => {
    // As mineflayer-auto-eat does it: its look at hunger calls this.eat().
    const meals = [];
    let finish;
    const plugin = {
        _eating: false,
        async eat() { meals.push('eat'); await new Promise(resolve => { finish = resolve; }); },
        async statusCheck() { try { await this.eat(); } catch { /* the plugin swallows it */ } },
    };
    const bot = { autoEat: plugin };
    attach(bot, ctx => shareEating(ctx));

    const shield = takeHand(bot, 'shield');
    await plugin.statusCheck();
    assert.deepEqual(meals, [], 'no meal while the shield is up');
    shield();

    const meal = plugin.statusCheck();
    await new Promise(setImmediate);
    assert.deepEqual(meals, ['eat']);
    assert.equal(itemInUse(bot), 'eat', 'the meal holds the hand');
    assert.equal(takeHand(bot, 'shield'), null, 'the shield waits');
    finish();
    await meal;
    assert.equal(itemInUse(bot), null, 'given back when the meal ends');
});

test('a meal by the Bedrock eater goes through the same hand', async () => {
    const bot = new EventEmitter();
    const bread = { name: 'bread', type: 1, count: 1 };
    bot.registry = { itemsByName: { bread: { id: 1, name: 'bread' } } };
    Object.assign(bot, { food: 10, health: 20, heldItem: null, currentWindow: null, isSleeping: false });
    bot.inventory = { items: () => (bot.food < 20 ? [bread] : []) };
    bot.equip = async item => { bot.heldItem = item; };
    let use = null;
    bot.consume = async () => { use = itemInUse(bot); bot.food = 20; };
    bot.autoEat = bedrockEater(bot, { log: () => {} });
    attach(bot, ctx => shareEating(ctx));
    bot.emit('spawn'); // the plugin's `eat` is there by the first spawn

    const shield = takeHand(bot, 'shield');
    await bot.autoEat.check();
    assert.equal(bot.food, 10, 'passed up while the shield is up');
    shield();
    await bot.autoEat.check();
    assert.equal(bot.food, 20);
    assert.equal(use, 'eat', 'the meal held the hand while it ate');
    assert.equal(itemInUse(bot), null);
});

test('a bot with no eating plugin has nothing to share', () => {
    const bot = {};
    attach(bot, ctx => shareEating(ctx));
    assert.deepEqual(bot, {});
});
