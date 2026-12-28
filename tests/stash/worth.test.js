// SPDX-License-Identifier: CC0-1.0
// What is worth a trip to a chest, and what the job in hand still needs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { countFamilies, heldBack, inWords, itemsNamed, worthStoring } from '../../src/agent/stash/worth.js';

const LIMITS = { gems: 1, metals: 6, dusts: 10 };
const RECIPES = {
    iron_pickaxe: { iron_ingot: 3, stick: 2 }, diamond_pickaxe: { diamond: 3, stick: 2 }, diamond_chestplate: { diamond: 8 },
    bucket: { iron_ingot: 3 }, iron_chestplate: { iron_ingot: 8 }, torch: { coal: 1, stick: 1 }, clock: { gold_ingot: 4, redstone: 1 }, oak_log: null,
};
const ITEMS = new Set([...Object.keys(RECIPES), 'diamond', 'iron_ingot', 'raw_iron', 'stick', 'coal', 'lapis_lazuli', 'redstone', 'gold_ingot']);
const held = (work, have = {}) => heldBack(work, { have, isItem: name => ITEMS.has(name), ingredientsOf: name => RECIPES[name] ?? null });
const stored = (bag, keep) => worthStoring(bag, LIMITS, keep)?.counts ?? null;

test('one gem is enough, six of a metal, ten of a dust', () => {
    assert.deepEqual(stored({ diamond: 1 }), { diamond: 1 });
    assert.equal(stored({ raw_iron: 5 }), null);
    assert.deepEqual(stored({ raw_iron: 6 }), { iron: 6 });
    assert.equal(stored({ raw_iron: 5, gold_ingot: 5 }), null, 'iron and gold do not add up');
    assert.equal(stored({ lapis_lazuli: 9, redstone: 9 }), null);
    assert.deepEqual(stored({ lapis_lazuli: 10 }), { lapis: 10 });
    assert.equal(stored({ cobblestone: 640, coal: 64 }), null);
});

test('raw metal, ore, ingots and blocks of a metal count together', () => {
    assert.deepEqual(stored({ raw_iron: 2, iron_ore: 1, iron_ingot: 3 }), { iron: 6 });
    assert.deepEqual(countFamilies({ gold_block: 1, raw_gold: 2 }), { gold: 11 });
});

test('what is held back stays, and only a spare that is worth it goes, the ingots last', () => {
    assert.equal(stored({ iron_ingot: 8 }, { iron: 3 }), null);
    assert.deepEqual(worthStoring({ iron_ingot: 4, raw_iron: 6 }, LIMITS, { iron: 3 }), { counts: { iron: 7 }, items: [{ name: 'raw_iron', count: 6 }, { name: 'iron_ingot', count: 1 }] });
    assert.equal(stored({ diamond: 5 }, { diamond: Infinity }), null);
});

test('a limit of nought is not a trip for nothing', () => {
    assert.equal(worthStoring({ diamond: 2 }, { gems: 0, metals: 0, dusts: 0 }, { diamond: 2 }), null);
});

test('items are found by name in a text, with their number', () => {
    assert.deepEqual(itemsNamed('Craft 2 iron pickaxes and a bucket', name => ITEMS.has(name)).found, { iron_pickaxe: 2, bucket: 1 });
});

test('a job that makes something of a metal keeps what that takes', () => {
    assert.deepEqual(held({ job: 'Craft an iron pickaxe and 2 buckets' }), { iron: 9 });
    assert.deepEqual(held({ job: 'Craft an iron pickaxe' }, { iron_pickaxe: 1 }), {}, 'it has one');
    assert.deepEqual(held({ job: 'Make a clock' }), { gold: 4, redstone: 1 });
    assert.equal(held({ job: 'Smelt the raw iron at the furnace' }).iron, Infinity);
    assert.equal(held({ job: 'Craft full iron armor' }).iron, Infinity);
    assert.equal(held({ job: 'Set up an enchanting table and enchant the sword' }).lapis, Infinity);
});

test('a job of its own to find something keeps nothing: storing it is the point', () => {
    assert.deepEqual(held({ job: 'Dig down to y -58 and mine diamonds' }), {});
    assert.equal(held({ job: 'Get 10 iron for me', forPlayer: true }).iron, Infinity, 'a player wants it brought');
});

test('a goal keeps metal for its next piece, and gems only when the piece can be made now', () => {
    assert.deepEqual(held({ goals: 'Craft an iron chestplate' }, { raw_iron: 2 }), { iron: 8 });
    assert.deepEqual(held({ goals: 'Craft a diamond chestplate' }, { diamond: 3 }), {});
    assert.deepEqual(held({ goals: 'Craft a diamond pickaxe' }, { diamond: 3 }), { diamond: 3 });
    assert.deepEqual(held({ goals: 'Get a full set of diamond gear' }, { diamond: 5 }), {});
});

test('counts in words', () => {
    assert.equal(inWords({ diamond: 5 }), '5 diamonds');
    assert.equal(inWords({ diamond: 1, iron: 7, lapis: 12 }), '1 diamond, 7 iron and 12 lapis');
});
