// SPDX-License-Identifier: CC0-1.0
// How things stand, in a few judged lines: only what is worth acting on is said.
import test from 'node:test';
import assert from 'node:assert/strict';
import { situationLines } from '../../src/agent/situation/lines.js';
import { installSituation } from '../../src/agent/situation/install.js';
import { run } from '../../src/agent/framework/index.js';
import { SITUATION } from '../../src/models/points.js';
import { LAST_SEEN } from '../../src/agent/library/points.js';
import { answer } from '../helpers/slots.js';

const fine = { freeSlots: 20, food: 12, timeOfDay: 3000, dimension: 'overworld', worn: [], here: { x: 0, y: 64, z: 0 }, home: null };
const lines = given => situationLines({ ...fine, ...given });

test('with nothing the matter nothing is said', () => assert.deepEqual(lines({}), []));

test('a bag that is filling up, and one that is full', () => {
    assert.match(lines({ freeSlots: 3 })[0], /3 slots/);
    assert.match(lines({ freeSlots: 0 })[0], /full/);
    assert.deepEqual(lines({ freeSlots: null }), [], 'a bag that can\'t say is not guessed about');
});

test('food that is running out', () => {
    assert.match(lines({ food: 2 })[0], /2 pieces/);
    assert.match(lines({ food: 0 })[0], /no food/i);
});

test('night is told before it falls and while it lasts, in minutes, and only where there is one', () => {
    assert.match(lines({ timeOfDay: 11800 })[0], /night in about 1 minute/i);
    assert.match(lines({ timeOfDay: 14000 })[0], /night.*about 8 more minutes/i);
    assert.deepEqual(lines({ timeOfDay: 14000, dimension: 'the_nether' }), []);
    assert.deepEqual(lines({ timeOfDay: 23500 }), []);
    assert.deepEqual(lines({ timeOfDay: undefined }), []);
});

test('tools about to break are named', () => assert.match(lines({ worn: [{ name: 'iron_pickaxe', left: 6 }] })[0], /iron_pickaxe \(6 uses left\)/));

test('home is told when it is a walk away', () => {
    assert.match(lines({ home: { name: 'home', x: -140, y: 64, z: 0 } })[0], /home is 140 blocks west/i);
    assert.deepEqual(lines({ home: { name: 'home', x: -10, y: 64, z: 0 } }), []);
    assert.deepEqual(lines({ home: { name: 'home', x: -140, y: 64, z: 0, has: ['chest', 'bed', 'furnace'] } }), ['Your home, with your chest, bed and furnace, is 140 blocks west.'],
        'one nobody named says how it is known');
});

test('it is read off the bot, for whoever decides or acts, and never stops a request', () => {
    const items = [{ name: 'bread', count: 2 }, { name: 'stone_pickaxe', count: 1, maxDurability: 131, durabilityUsed: 128 }];
    const bot = { inventory: { items: () => items, emptySlotCount: () => 1 }, time: { timeOfDay: 13500 }, game: { dimension: 'overworld' },
        entity: { position: { x: 0, y: 64, z: 0 } } };
    const agent = { name: 'Andy', bot, memory_bank: { recallPlace: name => name === 'home' ? [200, 64, 0] : undefined } };
    installSituation(agent, { config: { situation: true }, foods: () => ({ bread: 5 }) });
    const told = role => run(agent, SITUATION, () => [], role).join('\n');
    for (const part of [/1 slot\b/, /2 pieces/, /night/i, /stone_pickaxe \(3 uses/, /200 blocks east/]) assert.match(told('brain'), part);
    assert.match(told('task'), /2 pieces/);
    assert.equal(told('rp'), '');
    bot.inventory = null;
    assert.doesNotThrow(() => told('brain'));
});

test('with no food in the bag it says where the bot remembers some, in chests and in fields, and never asks with food at hand', () => {
    const asked = [], items = [{ name: 'rotten_flesh', count: 3 }];
    const bot = { inventory: { items: () => items, emptySlotCount: () => 20 }, time: { timeOfDay: 3000 }, game: { dimension: 'overworld' },
        entity: { position: { x: 0, y: 64, z: 0 } }, autoEat: { opts: { bannedFood: ['rotten_flesh'] } } };
    const agent = { name: 'Andy', bot, memory_bank: { recallPlace: () => undefined } };
    installSituation(agent, { config: { situation: true }, foods: () => ({ bread: 5, apple: 4, rotten_flesh: 4 }) });
    const told = () => run(agent, SITUATION, () => [], 'task').join('\n');
    assert.equal(told(), 'You carry no food.');
    const known = { item: 'You remember 5 bread in the chest at 40, 64, 0.', crop: 'You remember 12 ripe wheat at 0, 64, 90.' };
    answer(agent, LAST_SEEN, (what, { limit }) => { asked.push([what, limit]); return known[Object.keys(what)[0]]; });
    assert.equal(told(), `You carry no food. ${known.item} ${known.crop}`);
    assert.deepEqual(asked, [[{ item: ['bread', 'apple'] }, 2], [{ crop: ['wheat', 'carrots', 'potatoes', 'beetroots', 'sweet_berry_bush'] }, 1]]);
    known.item = null;
    assert.equal(told(), `You carry no food. ${known.crop}`);
    items.push({ name: 'bread', count: 1 });
    asked.length = 0;
    assert.equal(told(), 'You have 1 piece of food left.');
    assert.deepEqual(asked, []);
});
