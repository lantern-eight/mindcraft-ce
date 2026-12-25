// SPDX-License-Identifier: CC0-1.0
// What the bot carries for when it goes badly: which meal it eats when, and what is in its off-hand.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { chooseMeal, installEmergency, offHandWants, TOTEM } from '../../src/agent/reflexes/emergency.js';
import { bedrockEater } from '../../src/agent/bedrock/eating.js';
import { shouldEatToHeal } from '../../src/agent/library/skills.js';
import { attach } from '../helpers/attach.js';

const FOODS = { bread: { foodPoints: 5 }, apple: { foodPoints: 4 }, cooked_beef: { foodPoints: 8 }, golden_apple: { foodPoints: 4 }, chicken: { foodPoints: 2 }, rotten_flesh: { foodPoints: 4 }, pufferfish: { foodPoints: 1 } };
const meal = (names, food) => chooseMeal(names.map(name => ({ name })), FOODS, { food })?.name ?? null;

test('plain food is eaten first, the most filling of it', () => {
    assert.equal(meal(['apple', 'golden_apple', 'cooked_beef', 'rotten_flesh'], 10), 'cooked_beef');
    assert.equal(meal(['golden_apple', 'apple'], 10), 'apple', 'a golden apple is no plain food');
});

test('poor food and golden apples are eaten only by a bot that starves with nothing else, the apple last', () => {
    assert.equal(meal(['rotten_flesh', 'chicken'], 10), null);
    assert.equal(meal(['rotten_flesh', 'chicken'], 6), 'chicken');
    assert.equal(meal(['golden_apple', 'rotten_flesh'], 3), 'rotten_flesh');
    assert.equal(meal(['golden_apple'], 10), null);
    assert.equal(meal(['golden_apple'], 3), 'golden_apple');
    assert.equal(meal(['pufferfish', 'stick'], 0), null, 'never a pufferfish');
});

test('badly hurt with a mob about, the golden apple comes before the bread', () => {
    const items = [{ name: 'bread' }, { name: 'golden_apple' }];
    assert.equal(chooseMeal(items, FOODS, { food: 12, health: 6, danger: true }).name, 'golden_apple');
    assert.equal(chooseMeal(items, FOODS, { food: 12, health: 6 }).name, 'bread', 'after a fall, with nothing about');
    assert.equal(chooseMeal(items, FOODS, { food: 12, health: 12, danger: true }).name, 'bread');
});

test('the skills that eat to heal take the same choice', () => {
    const { bot } = standIn(['golden_apple'], { food: 12, health: 11 });
    assert.equal(shouldEatToHeal(bot), false, 'the apple is not for that');
    const fed = standIn(['golden_apple', 'bread'], { food: 12, health: 11 });
    assert.equal(shouldEatToHeal(fed.bot), true);
});

test('hurt, a totem takes the shield\'s place, and gives it back once the bot is whole', () => {
    const wants = more => offHandWants({ health: 20, holds: 'shield', totem: true, shield: false, shieldUp: false, ...more });
    assert.equal(wants(), null);
    assert.equal(wants({ health: 8 }), TOTEM);
    assert.equal(wants({ health: 8, shieldUp: true }), null, 'not while the shield is up');
    assert.equal(wants({ health: 8, totem: false }), null);
    assert.equal(wants({ health: 10, holds: TOTEM, totem: false, shield: true }), null, 'not well yet');
    assert.equal(wants({ health: 14, holds: TOTEM, totem: false, shield: true }), 'shield');
    assert.equal(wants({ holds: null }), TOTEM, 'with no shield it is carried there');
    assert.equal(wants({ holds: null, shield: true }), null, 'with one, that hand is the shield\'s');
    assert.equal(wants({ holds: 'filled_map' }), null, 'what someone put there stays');
    assert.equal(wants({ holds: 'filled_map', health: 4 }), TOTEM, 'but for its life');
});

const stops = [];
afterEach(() => { for (const stop of stops.splice(0)) stop(); });

// A bot with an eating plugin that eats what it is handed. Its game data has foods the way Java's has.
function standIn(names, { food = 10, health = 20 } = {}) {
    const bot = new EventEmitter(), eaten = [], held = [];
    const slots = new Array(46).fill(null);
    Object.assign(bot, {
        food, health, registry: { foodsByName: FOODS, entitiesByName: { zombie: { type: 'hostile' } } }, entity: { position: { distanceTo: () => 0 } },
        entities: {}, inventory: { slots, items: () => names.map(name => ({ name, type: 1 })) },
        equip: async (item, where) => { held.push([item.name, where]); slots[45] = item; },
        autoEat: { eat: async options => { eaten.push(options?.food?.name ?? 'whatever'); } },
    });
    const shield = { up: false };
    stops.push(attach(bot, ctx => { installEmergency(ctx, shield); return ctx.stop; }));
    return { bot, eaten, held, shield };
}

test('the plugin\'s meals go through the choice, and one named by whoever asked for it does not', async () => {
    const { bot, eaten } = standIn(['golden_apple', 'bread']);
    await bot.autoEat.eat();
    assert.deepEqual(eaten, ['bread']);
    await bot.autoEat.eat({ food: { name: 'golden_apple' } });
    assert.deepEqual(eaten, ['bread', 'golden_apple']);
    const hungry = standIn(['rotten_flesh'], { food: 12 });
    assert.equal(await hungry.bot.autoEat.eat(), false);
    hungry.bot.food = 5;
    await hungry.bot.autoEat.eat();
    assert.deepEqual(hungry.eaten, ['rotten_flesh']);
});

test('hurt with a totem in the bag, it goes in the off-hand by itself', async () => {
    const { bot, held, shield } = standIn([TOTEM]);
    bot.inventory.slots[45] = { name: 'shield' };
    await new Promise(resolve => setTimeout(resolve, 400));
    assert.deepEqual(held, []);
    shield.up = true;
    bot.health = 5;
    await new Promise(resolve => setTimeout(resolve, 400));
    assert.deepEqual(held, [], 'the shield is up');
    shield.up = false;
    await new Promise(resolve => setTimeout(resolve, 400));
    assert.deepEqual(held, [[TOTEM, 'off-hand']]);
});

test('Bedrock\'s eater asks with only banned food in the bag, and eats what it is then handed', async () => {
    const eaten = [];
    const bot = Object.assign(new EventEmitter(), {
        food: 4, health: 20, registry: { itemsByName: { rotten_flesh: {} } }, heldItem: null,
        inventory: { items: () => [{ name: 'rotten_flesh', type: 1 }] },
        equip: async item => { bot.heldItem = item; }, consume: async () => { eaten.push(bot.heldItem.name); },
    });
    const eater = bedrockEater(bot, { log: () => {} });
    await eater.check();
    assert.deepEqual(eaten, [], 'nobody chose it');
    const own = eater.eat;
    eater.eat = asked => own(asked ?? { food: bot.inventory.items()[0] });
    await eater.check();
    assert.deepEqual(eaten, ['rotten_flesh']);
});
