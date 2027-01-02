// SPDX-License-Identifier: CC0-1.0
// !markRememberedChests: a player says whose the chests the bot remembers are, many at once, by how far away
// they are or by the place they are in ("anything out past my base is loot"). Only chests nobody has spoken
// for are marked. What the bot remembers is handed in, as world memory would answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LAST_SEEN } from '../../src/agent/library/points.js';
import { createChestBook } from '../../src/agent/storage/chest_book.js';
import { getCommand } from '../../src/agent/commands/index.js';
import { markRemembered } from '../../src/agent/storage/commands.js';
import { installStorage } from '../../src/agent/storage/install.js';
import { fakeChestBot } from '../helpers/fake_chest_bot.js';
import { answer } from '../helpers/slots.js';
import { tempDir } from '../helpers/temp_dir.js';
import { WORLD_MEMORY } from '../../src/agent/memory/points.js';
import { turnOf } from '../helpers/turn.js';

const thing = (x, z, name = 'chest') => ({ x, y: 40, z, name });
// The bot at the origin. It remembers two chests at home, three out in the world (one a barrel), and a furnace.
const REMEMBERED = [thing(3, 0), thing(5, 0), thing(120, 0), thing(0, -300), thing(400, 400, 'barrel')];
function setup({ remembered = REMEMBERED, places = {}, ...rest } = {}) {
    const { bot } = fakeChestBot({ chests: {} });
    bot.players = { Alice: {} };
    const book = createChestBook({ scope: 'test' });
    const deps = { book, name: 'Keeper', asked: true, by: 'Alice', rememberedChests: () => remembered, placeNamed: name => places[name.toLowerCase()] ?? null, ...rest };
    return { bot, book, deps };
}
const owners = book => Object.fromEntries(REMEMBERED.map(t => [`${t.x},${t.z}`, book.at(t.x, t.y, t.z)?.owner ?? null]));

test('"anything more than 64 blocks out is loot": every remembered chest that far with no owner yet is marked', () => {
    const { bot, book, deps } = setup();
    const result = markRemembered(bot, 'anywhere', 64, 'loot', deps);
    assert.equal(result.status, 'ok', result.text);
    assert.equal(result.text, 'Marked 3 chests you remember, more than 64 blocks from here, as loot (a found chest: you may take from it freely, and never put things in it): '
        + '120, 40, 0; 0, 40, -300; 400, 40, 400.');
    assert.deepEqual(owners(book), { '3,0': null, '5,0': null, '120,0': 'loot', '0,-300': 'loot', '400,400': 'loot' });
});

test('the two halves of a remembered double chest are one chest, marked once with both halves', () => {
    // One double chest remembered half by half, as each was seen (facing west: the right half is the northern one);
    // another remembered whole, its halves joined; and a single chest.
    const remembered = [
        { ...thing(200, 0), state: { facing: 'west', type: 'right' } },
        { ...thing(200, 1), state: { facing: 'west', type: 'left' } },
        { ...thing(300, 0), also: { x: 301, y: 40, z: 0 } },
        thing(400, 0),
    ];
    const { bot, book, deps } = setup({ remembered });
    const result = markRemembered(bot, 'anywhere', 64, 'loot', deps);
    assert.equal(result.status, 'ok', result.text);
    assert.match(result.text, /^Marked 3 chests you remember, .*: 200, 40, 0; 300, 40, 0; 400, 40, 0\.$/);
    assert.deepEqual(book.list().map(entry => [entry.x, entry.z, entry.also && [entry.also.x, entry.also.z]]),
        [[200, 0, [200, 1]], [300, 0, [301, 0]], [400, 0, null]]);
    // Either half answers for the chest.
    assert.equal(book.at(200, 40, 1)?.owner, 'loot');
    assert.equal(book.at(301, 40, 0)?.owner, 'loot');
});

test('a chest that already has an owner is never overwritten, and the result says how many were left', () => {
    const { bot, book, deps } = setup();
    book.mark({ x: 120, y: 40, z: 0, also: null, name: 'chest' }, { owner: 'Alice' });
    const result = markRemembered(bot, 'anywhere', 64, 'loot', deps);
    assert.match(result.text, /^Marked 2 chests you remember, more than 64 blocks from here, as loot/);
    assert.match(result.text, /1 chest there already had an owner and was left as it is\.$/);
    assert.equal(book.at(120, 40, 0).owner, 'Alice');
    // Nothing left to mark: said plainly.
    const again = markRemembered(bot, 'anywhere', 64, 'loot', deps);
    assert.equal(again.status, 'failed');
    assert.equal(again.text, 'You remember no chest with no owner yet more than 64 blocks from here. 3 there already have one.');
});

test('"the chests in the mineshaft are loot": the chests inside a place the bot knows by name', () => {
    const places = { mineshaft: { name: 'Mineshaft', min: { x: 100, y: 30, z: -10 }, max: { x: 130, y: 50, z: 10 } } };
    const { bot, book, deps } = setup({ places });
    const result = markRemembered(bot, 'mineshaft', 0, 'loot', deps);
    assert.equal(result.status, 'ok', result.text);
    assert.match(result.text, /^Marked 1 chest you remember, in "Mineshaft", as loot .*: 120, 40, 0\.$/);
    assert.deepEqual(owners(book), { '3,0': null, '5,0': null, '120,0': 'loot', '0,-300': null, '400,400': null });
    // Both: in the place, and that far away.
    const none = markRemembered(bot, 'mineshaft', 200, 'Alice', deps);
    assert.equal(none.status, 'failed');
    assert.match(none.text, /^You remember no chest with no owner yet in "Mineshaft" and more than 200 blocks from here\./);

    const unknown = markRemembered(bot, 'the tower', 0, 'loot', deps);
    assert.equal(unknown.status, 'failed');
    assert.match(unknown.text, /^You know no place called "the tower"\. !places lists the places you know, and !namePlace names the one you stand in\.$/);
    answer(bot, LAST_SEEN, ({ place }) => place && 'The nearest places you know: "Mineshaft" near 100, 30, -10.');
    assert.match(markRemembered(bot, 'the tower', 0, 'loot', deps).text, /the one you stand in\. The nearest places you know: "Mineshaft" near 100, 30, -10\.$/);
    answer(bot, LAST_SEEN, null);
    // A place a player told of that the bot has not seen has no bounds yet.
    const told = setup({ places: { camp: { name: 'camp', kind: 'told', spot: { x: 9, y: null, z: 9 } } } });
    assert.match(markRemembered(told.bot, 'camp', 0, 'loot', told.deps).text, /^You have not seen "camp" yet, so you know of no chest in it\./);
});

test('it must be said where: never every chest the bot remembers at once', () => {
    const { bot, book, deps } = setup();
    for (const where of ['anywhere', '', 'any']) {
        const result = markRemembered(bot, where, 0, 'loot', deps);
        assert.equal(result.status, 'failed');
        assert.match(result.text, /^Say where: a place you know by name, or how far from here/);
    }
    assert.deepEqual(Object.values(owners(book)).filter(Boolean), []);
});

test('only a player can say whose chests nobody has spoken for are, and an owner has to be given', () => {
    const { bot, book, deps } = setup({ asked: false, by: null });
    const alone = markRemembered(bot, 'anywhere', 64, 'loot', deps);
    assert.equal(alone.status, 'failed');
    assert.match(alone.text, /^Only a player can say a chest is loot/);
    assert.match(markRemembered(bot, 'anywhere', 64, 'same', deps).text, /Nothing to change/);
    // Nor its own or shared: chests nobody has spoken for are a player's to say about, whatever the word.
    for (const owner of ['shared', 'Keeper', 'Alice']) {
        const result = markRemembered(bot, 'anywhere', 64, owner, deps);
        assert.equal(result.status, 'failed', owner);
        assert.match(result.text, /^Nobody has said whose these chests are, and only a player can say it\./, owner);
    }
    assert.deepEqual(Object.values(owners(book)).filter(Boolean), []);
});

test('many chests are marked, and the result lists only the first few', () => {
    const remembered = Array.from({ length: 14 }, (_, i) => thing(100 + i * 3, 0));
    const { bot, book, deps } = setup({ remembered });
    const result = markRemembered(bot, 'anywhere', 64, 'shared', deps);
    assert.match(result.text, /^Marked 14 chests you remember, more than 64 blocks from here, as shared: 100, 40, 0; .*; 121, 40, 0; and 6 more\.$/);
    assert.equal(book.list({ owner: 'shared' }).length, 14);
});

test('without world memory the bot knows only the chests it sees, and says so', () => {
    const { bot, deps } = setup({ rememberedChests: () => null });
    const result = markRemembered(bot, 'anywhere', 64, 'loot', deps);
    assert.equal(result.status, 'failed');
    assert.match(result.text, /^You remember no chests: world memory is off\. Mark the chests you can see with !markChests\./);
});

test('installed, the command asks world memory for the chests and the place, and a player is behind it', async () => {
    const { bot } = fakeChestBot({ chests: {} });
    bot.on = () => {};
    const askedFor = [];
    const agent = { name: 'Keeper', bot, handleMessage: turnOf((source, run) => run()) };
    // World memory, as its handle answers.
    answer(agent, WORLD_MEMORY, {
        isOpen: true,
        thingsWithin: (min, max, options) => { askedFor.push(options.names); return [thing(120, 0), thing(3, 0)]; },
        placeNamed: name => (name === 'mine' ? { name: 'mine', min: { x: 100, y: 0, z: -5 }, max: { x: 140, y: 80, z: 5 } } : null),
    });
    const storage = installStorage(agent, { config: { chest_sorting: true, host: 'localhost', port: 25565, world_id: 'mark-remembered' },
        bookDir: tempDir('mark-remembered-') });
    assert.ok(storage.commands.includes('!markRememberedChests'));
    const alone = await agent.handleMessage('system', () => getCommand('!markRememberedChests', agent).perform(agent, 'mine', 0, 'loot'));
    assert.match(alone, /^Only a player can say a chest is loot/);
    const said = await agent.handleMessage('Alice', () => getCommand('!markRememberedChests', agent).perform(agent, 'mine', 0, 'loot'));
    assert.match(said, /^Marked 1 chest you remember, in "mine", as loot .*: 120, 40, 0\.$/);
    assert.deepEqual(askedFor.at(-1), ['chest', 'trapped_chest', 'barrel']);
    assert.equal(storage.book().at(120, 40, 0).owner, 'loot');
    assert.equal(storage.book().at(3, 40, 0), null);
});
