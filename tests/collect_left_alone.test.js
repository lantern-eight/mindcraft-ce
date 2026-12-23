// SPDX-License-Identifier: CC0-1.0
// Collecting that takes nothing because the only block of the kind may not be broken says so, and why. Of a kind
// the world has more of it says too that no other was found, which fair play answers with its hint to explore.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { collectBlocks } from '../src/agent/library/mining.js';
import { leftAloneNote } from '../src/agent/library/left_alone.js';
import { refusalError } from '../src/agent/neighbor/enforce.js';
import { PROTECTOR } from '../src/agent/neighbor/points.js';
import { answer } from './helpers/slots.js';
import { withSearchHint } from '../src/agent/fairplay/commands.js';
import { problemMessage } from '../src/agent/user_messages.js';

const table = { name: 'crafting_table', type: 7, position: new Vec3(0, -61, 0) };
const bare = () => ({ on() {}, off() {}, emit() {}, inventory: { items: () => [] }, game: { gameMode: 'survival' } });
const movements = (cantBreak = [], liquidAt = () => false) => ({
    blocksCantBreak: new Set(cantBreak),
    getBlock: (p, x, y, z) => ({ liquid: liquidAt(p.x + x, p.y + y, p.z + z) }),
});

test('a block the good-neighbor rule protects is named with the words of a refused dig', () => {
    const bot = bare();
    const words = block => (block === table ? refusalError(block, { why: 'kept', owner: 'Player', text: 'I built it for Player' }).message : null);
    answer(bot, PROTECTOR, { words });
    const note = leftAloneNote(bot, table, movements());
    assert.match(note, /^The crafting_table found may not be broken\. Breaking crafting_table at 0, -61, 0 refused: I built it for Player\./);
    assert.match(note, /!allowBreak 0, -61, 0/);
});

test('a block collecting passes over for its own reasons says which', () => {
    const chest = { name: 'chest', type: 9, position: new Vec3(2, -60, 0) };
    assert.match(leftAloneNote(bare(), chest, movements([9])), /chest found at 2, -60, 0 is left alone by collecting: collecting does not break chest\. .*!breakBlockAt/);
    assert.match(leftAloneNote(bare(), table, movements([], (x, y, z) => x === 1 && y === -61 && z === 0)), /water or lava beside it would flow in/);
    assert.match(leftAloneNote(bare(), table, movements()), /something on top of it would fall/);
    assert.equal(leftAloneNote(bare(), null, movements()), null);
});

test('of a kind that is found in the wild it also says no other was, and fair play adds its hint to explore', async () => {
    const bot = bare();
    const cabin = { name: 'oak_log', type: 3, position: new Vec3(4, 70, 1) };
    answer(bot, PROTECTOR, { words: block => refusalError(block, { why: 'not a tree', text: "it is not part of a tree I can see, so it may be someone's build" }).message });
    const run = block => collectBlocks(bot, block.name, 10, { find: () => [], pickup: async () => {}, whyNone: () => leftAloneNote(bot, block, movements()) });
    const told = withSearchHint(await run(cabin), { remembers: true });
    assert.match(told.text, /The oak_log found may not be broken\. Breaking oak_log at 4, 70, 1 refused: it is not part of a tree/);
    assert.match(told.text, /!allowBreak 4, 70, 1/, 'the reason is still there');
    assert.match(told.text, /No other oak_log free to take was found nearby\. \(Fair play: .*Explore to look/);
    assert.equal(problemMessage(told, { name: 'collectBlocks', arguments: { type: 'oak_log' } }), "I couldn't find more wood nearby.");
    for (const name of ['stone', 'iron_ore', 'oak_leaves', 'sugar_cane', 'cobblestone'])
        assert.match(leftAloneNote(bot, { ...cabin, name }, movements()), /No other/, name);
    for (const name of ['crafting_table', 'chest', 'oak_planks', 'torch'])
        assert.doesNotMatch(leftAloneNote(bot, { ...cabin, name }, movements()), /No other/, name);
    // One left for collecting's own reasons is no different.
    assert.match(leftAloneNote(bare(), cabin, movements()), /use !breakBlockAt\. No other oak_log free to take was found nearby\./);
});

test('of water and lava it gives no reason, as they are taken up with a bucket and not dug', () => {
    for (const name of ['water', 'lava'])
        assert.equal(leftAloneNote(bare(), { name, type: 2, position: new Vec3(0, 62, 0) }, movements([], () => true)), null);
});

test('collecting with nothing to take gives that reason as its blocker, and "none found" when there is none', async () => {
    const run = whyNone => collectBlocks(bare(), 'crafting_table', 1, { find: () => [], pickup: async () => {}, whyNone });
    const told = await run(() => 'The crafting_table found may not be broken. Breaking crafting_table at 0, -61, 0 refused: I built it for Player.');
    assert.equal(told.status, 'blocked');
    assert.match(told.text, /^Broke 0\/1 crafting_table; acquired no items\. Blocker: The crafting_table found may not be broken\./);
    // Someone made that table: there is no other to go looking for, so fair play's "explore to look" is not added,
    // and the player is not told the bot could not find one.
    assert.equal(withSearchHint(told, { remembers: true }), told);
    assert.equal(problemMessage(told, { name: 'collectBlocks', arguments: { type: 'crafting_table' } }), "I'm having trouble gathering crafting table.");
    for (const none of [null, () => null]) assert.match((await run(none)).text, /Blocker: No reachable crafting_table found nearby\./);
});
