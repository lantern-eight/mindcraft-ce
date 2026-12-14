// SPDX-License-Identifier: CC0-1.0
// A fetch that comes up short says where else the bot remembers the item: in a chest nobody has spoken for,
// near or far, with the question to ask a player. And !recall is told whose each remembered chest is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createChestBook } from '../../src/agent/storage/chest_book.js';
import { fetchHere, holdersBeyondWalk } from '../../src/agent/storage/stow_commands.js';
import { installStorage } from '../../src/agent/storage/install.js';
import { chestOwnersOf } from '../../src/agent/library/chest_owners.js';
import { fakeChestBot } from '../helpers/fake_chest_bot.js';

const row = (size, stacks = []) => Array.from({ length: size }, (_, i) => stacks[i] ?? null);
const posOf = id => Object.fromEntries(id.split(',').map((n, i) => ['xyz'[i], Number(n)]));
const found = id => ({ id, ...posOf(id), also: null, name: 'chest' });
/** How the commands find and reach chests in a fake room; what each chest holds is believed as it is. */
const deps = (room, rest = {}) => ({
    nearestBlocks: () => [...room.chests.keys()].map(id => room.blockAt(posOf(id))),
    blockAt: (bot, pos) => room.blockAt(pos),
    goTo: async (bot, chest) => room.goTo(chest),
    inView: () => true,
    hands: { pauseMs: 0, settleMs: 0 },
    contentsOf: chest => {
        const slots = room.contents(chest.id);
        const items = {};
        for (const stack of slots) if (stack) items[stack.name] = (items[stack.name] ?? 0) + stack.count;
        return { items, free: slots.filter(slot => !slot).length };
    },
    name: 'Keeper',
    ...rest,
});
// What world memory remembers far away, as its item search answers: nearest first.
const far = (x, z, items, name = 'chest') => ({ x, y: 40, z, name, items, total: Object.values(items).reduce((a, b) => a + b, 0), distance: Math.hypot(x, z), lookedAt: 1 });

test('short of iron beside an unclaimed chest that holds it: the result asks, and says how a player unlocks it', async () => {
    const { bot, room } = fakeChestBot({ chests: { '0,64,0': row(27, ['iron_ingot x2']), '6,64,0': row(27, ['iron_ingot x30']) } });
    const book = createChestBook({ scope: 'test' });
    book.mark(found('0,64,0'), { owner: 'me' });
    const result = await fetchHere(bot, 'iron_ingot', 10, deps(room, { book, asked: false }));
    assert.equal(result.status, 'partial');
    assert.match(result.text, /^Took 2 of the 10 iron_ingot:/);
    assert.match(result.text, /\n- The chest at 6, 64, 0 held 30 iron_ingot when you last looked, but nobody has said whose it is: ask a player whether you may take from it\. /);
    assert.match(result.text, /If they say it is a found chest, mark it with !markChest\(6, 64, 0, "loot", "same"\); for this once, a player can have you use !takeFromChestAt\./);
    assert.deepEqual(room.opens, ['0,64,0'], 'the unclaimed chest was not opened');
});

test('chests the bot remembers farther away than a fetch walks: unclaimed ones are asked about, usable ones named', async () => {
    const { bot, room } = fakeChestBot({ chests: { '0,64,0': row(27) } });
    const book = createChestBook({ scope: 'test' });
    book.mark(found('0,64,0'), { owner: 'me' });
    book.mark({ x: 300, y: 40, z: 0, also: null, name: 'chest' }, { owner: 'loot' });
    book.mark({ x: 500, y: 40, z: 0, also: null, name: 'chest' }, { owner: 'Alice' });
    const asked = [];
    const remembered = name => {
        asked.push(name);
        return [far(20, 0, { iron_ingot: 99 }), far(120, -300, { iron_ingot: 12 }), far(300, 0, { iron_ingot: 7 }), far(500, 0, { iron_ingot: 64 }),
            far(700, 0, { iron_ingot: 3 }, 'oak_shelf')];
    };
    const result = await fetchHere(bot, 'iron_ingot', 4, deps(room, { book, asked: false, remembered }));
    assert.equal(result.status, 'failed');
    assert.deepEqual(asked, ['iron_ingot']);
    assert.match(result.text, /^You know of no iron_ingot in a chest you may take from within 64 blocks\./);
    assert.match(result.text, /\n- Farther away, you remember 12 iron_ingot in an unclaimed chest at 120, 40, -300 \(\d+ blocks away\): ask a player whether you may take from it\. /);
    assert.match(result.text, /\n- Farther away, you remember 7 iron_ingot in the chest at 300, 40, 0 \(loot\), \d+ blocks away: go there and fetch again\./);
    assert.doesNotMatch(result.text, /500, 40, 0/, 'Alice\'s chest is not offered on the bot\'s own idea');
    assert.doesNotMatch(result.text, /20, 40, 0/, 'a chest within fetch range is the fetch\'s own business');
    assert.doesNotMatch(result.text, /shelf/);
    assert.doesNotMatch(result.text, /Did you mean/);
    // With a player asking, Alice's chest is one to go to as well.
    const forBob = await fetchHere(bot, 'iron_ingot', 4, deps(room, { book, asked: true, by: 'Bob', remembered }));
    assert.match(forBob.text, /you remember 64 iron_ingot in the chest at 500, 40, 0 \(Alice's\)/);
});

test('chests beyond the walk are found past a base full of nearer ones', () => {
    // World memory as it answers: every holder of the item, nearest first, cut at the limit asked for.
    const holders = [
        ...Array.from({ length: 20 }, (_, i) => ({ x: i, y: 64, z: 5, name: 'chest', items: { iron_ingot: 3 }, distance: 5 + i })),
        { x: 200, y: 64, z: 0, name: 'barrel', items: { iron_ingot: 9 }, distance: 200 },
        { x: 90, y: 64, z: 0, name: 'chest', items: { iron_nugget: 9 }, distance: 90 },
    ];
    const memory = { findItem: (name, from, { limit = 5 } = {}) => holders.filter(hit => Object.keys(hit.items).some(item => item.includes(name)))
        .sort((a, b) => a.distance - b.distance).slice(0, limit) };
    assert.deepEqual(holdersBeyondWalk(memory, 'iron_ingot', { x: 0, y: 64, z: 0 }).map(hit => [hit.x, hit.z]), [[200, 0]]);
    assert.deepEqual(holdersBeyondWalk(null, 'iron_ingot', { x: 0, y: 64, z: 0 }), [], 'world memory off');
});

test('a fetch that got all it was asked for says nothing of chests elsewhere', async () => {
    const { bot, room } = fakeChestBot({ chests: { '0,64,0': row(27, ['iron_ingot x9']), '6,64,0': row(27, ['iron_ingot x30']) } });
    const book = createChestBook({ scope: 'test' });
    book.mark(found('0,64,0'), { owner: 'me' });
    const result = await fetchHere(bot, 'iron_ingot', 4, deps(room, { book, asked: false, remembered: () => [far(120, -300, { iron_ingot: 12 })] }));
    assert.equal(result.status, 'ok');
    assert.doesNotMatch(result.text, /unclaimed|nobody has said|Farther away/);
});

test('chest sorting tells !recall whose a remembered chest is', () => {
    const { bot, room } = fakeChestBot({ chests: { '0,64,0': row(27) } });
    bot.on = () => {};
    const agent = { name: 'Owner', bot };
    assert.equal(chestOwnersOf(bot)({ x: 0, y: 64, z: 0, name: 'chest' }), null, 'nothing installed: nothing said');
    const storage = installStorage(agent, { config: { chest_sorting: true, host: 'localhost', port: 25565, world_id: 'chest-owners' },
        bookDir: mkdtempSync(path.join(tmpdir(), 'chest-owners-')), deps: deps(room) });
    const whose = chestOwnersOf(bot);
    assert.equal(whose({ x: 0, y: 64, z: 0, name: 'chest' }), 'unclaimed');
    for (const [owner, said] of [['me', 'your own'], ['shared', 'shared'], ['loot', 'loot'], ['Alice', 'Alice\'s']]) {
        storage.book().mark(found('0,64,0'), { owner });
        assert.equal(whose({ x: 0, y: 64, z: 0, name: 'chest' }), said);
    }
    assert.equal(whose({ x: 9, y: 64, z: 9, name: 'barrel' }), 'unclaimed');
    assert.equal(whose({ x: 9, y: 64, z: 9, name: 'furnace' }), null, 'no chest: nothing to say');
    assert.equal(whose({ x: 9, y: 64, z: 9, name: 'oak_shelf' }), null);
});
