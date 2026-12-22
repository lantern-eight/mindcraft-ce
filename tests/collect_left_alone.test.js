// SPDX-License-Identifier: CC0-1.0
// Collecting that takes nothing because the only block of the kind may not be broken says so, and why. It used
// to answer "No reachable crafting_table found nearby" of the table the bot had just set down.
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

test('collecting with nothing to take gives that reason as its blocker, and "none found" when there is none', async () => {
    const run = whyNone => collectBlocks(bare(), 'crafting_table', 1, { find: () => [], pickup: async () => {}, whyNone });
    const told = await run(() => 'The crafting_table found may not be broken. Breaking crafting_table at 0, -61, 0 refused: I built it for Player.');
    assert.equal(told.status, 'blocked');
    assert.match(told.text, /^Broke 0\/1 crafting_table; acquired no items\. Blocker: The crafting_table found may not be broken\./);
    // Nothing was searched for in vain, so fair play's "explore to look" is not added, and the player is not
    // told the bot could not find one.
    assert.equal(withSearchHint(told, { remembers: true }), told);
    assert.equal(problemMessage(told, { name: 'collectBlocks', arguments: { type: 'crafting_table' } }), "I'm having trouble gathering crafting table.");
    for (const none of [null, () => null]) assert.match((await run(none)).text, /Blocker: No reachable crafting_table found nearby\./);
});
