// SPDX-License-Identifier: CC0-1.0
// What a tool says came of it is what came of it: food the reflexes ate first, a drop picked up before the sweep, and docs
// that speak of errors.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import Vec3 from 'vec3';
import { ateLately, pickedUpLately, toldOfPickups, watchLately } from '../src/agent/library/lately.js';
import { asToolResult } from '../src/agent/tool_result.js';
import { startBotWatches } from '../src/utils/bot_watches.js';
import { consume } from '../src/agent/library/skills.js';
import SearchSkills from '../src/agent/commands/tools/searchSkills.js';

function hungryBot(items) {
    const bag = items.map((item, slot) => ({ type: slot + 1, slot, ...item }));
    const bot = Object.assign(new EventEmitter(), {
        username: 'andy', output: '', food: 10, interrupt_code: false, entity: { position: new Vec3(0, 64, 0) },
        equip: () => Promise.resolve(), consume: () => Promise.resolve(),
    });
    bot.inventory = Object.assign(new EventEmitter(), {
        items: () => bag.filter(item => item.count > 0),
        findInventoryItem: name => bag.find(item => item.name === name && item.count > 0) ?? null,
    });
    /** One of these goes from the bag, and with it, when it was a meal, some hunger. */
    bot.lose = (name, { meal = false } = {}) => {
        const item = bag.find(each => each.name === name), before = { ...item };
        item.count--;
        bot.inventory.emit('updateSlot', item.slot, before, item.count ? { ...item } : null);
        if (meal) { bot.food += 6; bot.emit('health'); }
    };
    watchLately(bot);
    bot.emit('spawn');
    bot.emit('health');
    return bot;
}

test('food the reflexes ate a moment before the order was eaten', async () => {
    const bot = hungryBot([{ name: 'bread', count: 1 }]);
    bot.lose('bread', { meal: true });
    assert.equal(ateLately(bot, 'bread', 15000), true);
    assert.equal(ateLately(bot, 'apple', 15000), false);
    assert.equal(await consume(bot, 'bread'), true);
    assert.match(bot.output, /You ate bread by yourself a moment ago, and have none left/);
});

test('food that was dropped was not eaten', async () => {
    const bot = hungryBot([{ name: 'bread', count: 1 }]);
    bot.lose('bread');
    assert.equal(await consume(bot, 'bread'), false);
    assert.match(bot.output, /do not have any bread/);
});

test('a meal that ends without word from the server is judged by the bag', async () => {
    const eaten = hungryBot([{ name: 'bread', count: 2 }]);
    eaten.consume = () => { eaten.lose('bread', { meal: true }); return Promise.reject(new Error('timed out waiting for completed_using_item')); };
    assert.equal(await consume(eaten, 'bread'), true);
    assert.match(eaten.output, /Consumed bread/);
    const not = hungryBot([{ name: 'bread', count: 2 }]);
    not.consume = () => Promise.reject(new Error('timed out'));
    await assert.rejects(consume(not, 'bread'), /timed out/);
});

test('a full bot is told that it is not hungry', async () => {
    const bot = hungryBot([{ name: 'bread', count: 2 }]);
    bot.consume = () => Promise.reject(new Error('Food is full'));
    assert.equal(await consume(bot, 'bread'), false);
    assert.match(bot.output, /not hungry/);
});

test('what the bot picked up is told of once, and only what it picked up itself', () => {
    const bot = hungryBot([]);
    bot.emit('playerCollect', { username: 'andy' }, { id: 7, name: 'item' });
    bot.emit('playerCollect', { username: 'Sam' }, { id: 8, name: 'item' });
    assert.deepEqual(pickedUpLately(bot, 5000), [7]);
    toldOfPickups(bot);
    assert.deepEqual(pickedUpLately(bot, 5000), []);
});

test('text is judged by its first line, and skill docs are never a failure', async () => {
    assert.equal(asToolResult('Could not find any wool.').status, 'failed');
    assert.equal(asToolResult('Error: no such place.').status, 'failed');
    assert.equal(asToolResult('Notes:\n- the furnace failed yesterday').status, 'ok');
    const docs = 'skills.x(bot): returns false when it failed or could not reach it.';
    const agent = { prompter: { skill_libary: { getRelevantSkillDocs: () => Promise.resolve(docs) } } };
    assert.equal(asToolResult(await new SearchSkills().execute(agent, 'failed digs')).status, 'ok');
    agent.prompter.skill_libary.getRelevantSkillDocs = () => Promise.reject(new Error('no library'));
    assert.equal(asToolResult(await new SearchSkills().execute(agent, 'x')).status, 'failed');
});

test('a bot of either edition is watched from the start', () => {
    const bot = Object.assign(new EventEmitter(), { username: 'andy', food: 10, _client: new EventEmitter(), entities: {} });
    startBotWatches(bot);
    bot.emit('playerCollect', { username: 'andy' }, { id: 7, name: 'item' });
    assert.deepEqual(pickedUpLately(bot, 5000), [7]);
});
