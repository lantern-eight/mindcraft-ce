// SPDX-License-Identifier: CC0-1.0
// A hurt bot eats while it waits for the morning, when the food in its bag brings its health back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadGameData } from '../helpers/game_data.js';
import { GAME_VERSION } from '../helpers/game_version.js';
import minecraftData from 'minecraft-data';

await loadGameData();
const { createMeals, mealHeals } = await import('../../src/agent/nights/meal.js');

test('it eats when it is hurt, too hungry to heal, and has enough to get there with a piece to spare', () => {
    const beef = new Array(5).fill(3);
    assert.equal(mealHeals({ health: 15, food: 15, pieces: beef }), true);
    assert.equal(mealHeals({ health: 20, food: 15, pieces: beef }), false, 'whole');
    assert.equal(mealHeals({ health: 15, food: 18, pieces: beef }), false, 'it heals as it is');
    assert.equal(mealHeals({ health: 15, food: 15, pieces: [3] }), false, 'the last piece stays');
    assert.equal(mealHeals({ health: 15, food: 9, pieces: [3, 3, 3] }), false, 'six of the nine it takes would be for nothing');
    assert.equal(mealHeals({ health: 15, food: 15, pieces: [] }), false);
});

function hungry({ items, health = 14, food = 14, feeds = true }) {
    const registry = minecraftData(GAME_VERSION), bag = new Map(Object.entries(items)), eaten = [], said = [];
    const bot = {
        registry, health, food, output: '', interrupt_code: false, autoEat: { opts: { bannedFood: ['rotten_flesh'] } }, entity: {},
        inventory: { items: () => [...bag].filter(([, count]) => count > 0).map(([name, count]) => ({ name, count })) },
        equip: item => { bot.holds = item; return Promise.resolve(); },
        consume() {
            if (!feeds) return Promise.reject(new Error('no'));
            bag.set(bot.holds.name, bag.get(bot.holds.name) - 1);
            eaten.push(bot.holds.name);
            bot.food = Math.min(20, bot.food + registry.foodsByName[bot.holds.name].foodPoints);
            return Promise.resolve();
        },
    };
    return { bot, eaten, said, meals: createMeals(bot, text => said.push(text)) };
}

test('it goes on while it heals, a piece at a time, and keeps the last', async () => {
    const { bot, eaten, said, meals } = hungry({ items: { beef: 4, rotten_flesh: 9, golden_apple: 1 } });
    assert.equal(await meals.have(), true);
    assert.equal(await meals.have(), true);
    assert.deepEqual([bot.food, eaten.length], [20, 2]);
    assert.equal(await meals.have(), false, 'full');
    bot.health = 16; bot.food = 17; // healing took it
    assert.equal(await meals.have(), true);
    bot.food = 17;
    assert.equal(await meals.have(), false, 'one piece is left');
    assert.deepEqual(eaten, ['beef', 'beef', 'beef']);
    assert.equal(said.length, 1, 'told once');
});

test('a meal that comes to nothing is not tried again at once', async () => {
    let tries = 0;
    const { bot, meals } = hungry({ items: { beef: 4 }, feeds: false });
    const { consume } = bot;
    bot.consume = () => { tries++; return consume(); };
    assert.equal(await meals.have(), false);
    assert.equal(await meals.have(), false);
    assert.equal(tries, 1);
});
