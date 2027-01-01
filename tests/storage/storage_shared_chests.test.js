// SPDX-License-Identifier: CC0-1.0
// Chests shared among bots that play together: each tells of the ones it put down itself, the MindServer passes that on,
// and the others use them as shared ones. A player's chest, and one somebody else put down, never becomes shared.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { ActionManager } from '../../src/agent/action_manager.js';
import { ask, kernelFor, kernelOf } from '../../src/agent/framework/index.js';
import { CHEST_RULE } from '../../src/agent/library/points.js';
import { CHEST_OWNERS } from '../../src/agent/memory/points.js';
import { createChestBook } from '../../src/agent/storage/chest_book.js';
import { chestPlaced } from '../../src/agent/storage/made_chests.js';
import { createMates } from '../../src/agent/storage/mates.js';
import { chestsText, chestUseRefusal, markChest, markChests, takeFromChestAt } from '../../src/agent/storage/commands.js';
import { installStorage } from '../../src/agent/storage/install.js';
import { poolsFor } from '../../src/agent/storage/permit.js';
import { OWN_CHESTS } from '../../src/agent/storage/points.js';
import { fetchHere, putAwayHere } from '../../src/agent/storage/stow_commands.js';
import { ANY, putInto, takeFrom, useOne } from '../../src/agent/storage/take_put.js';
import { createSharedChests, serveSharedChests } from '../../src/mindcraft/shared_chests.js';
import { fakeChestBot } from '../helpers/fake_chest_bot.js';
import { tempDir } from '../helpers/temp_dir.js';
import { turnOf } from '../helpers/turn.js';

const HERE = 'world:12345/overworld', NETHER = 'world:12345/the_nether';
const ALONE = { asked: false, by: null };
const row = (...stacks) => Array.from({ length: 27 }, (_, i) => stacks[i] ?? null);
const posOf = id => Object.fromEntries(id.split(',').map((n, i) => ['xyz'[i], Number(n)]));
const found = (x, extra = {}) => ({ id: `${x},64,0`, x, y: 64, z: 0, also: null, name: 'chest', ...extra });
const chestBlock = x => ({ name: 'chest', position: { x, y: 64, z: 0 }, getProperties: () => ({ facing: 'north', type: 'single' }) });

// ---- What the book and the rules make of a mate's chest ----

/** A book with a chest Cora shares at 2, one of Alice's at 4, and one nobody has spoken for at 6. */
function room({ shared = [found(2)], extra = {} } = {}) {
    const mates = createMates();
    mates.hear({ scope: HERE, chests: shared.map(({ x, y, z, also, name }) => ({ by: 'Cora', x, y, z, also, name })) }, 'Bram');
    const book = createChestBook({ scope: HERE, mates: mates.in(HERE) });
    book.mark(found(4), { owner: 'Alice' });
    return { mates, book, chests: [2, 4, 6].map(x => found(x)), ...extra };
}

test('a mate\'s chest is used like a shared one, by the bot on its own idea too, and sorted only when asked', () => {
    const { book, chests } = room();
    const spots = ({ usable }) => usable.map(({ chest }) => chest.x);
    assert.deepEqual(spots(takeFrom(chests, book, ALONE)), [2]);
    assert.deepEqual(spots(putInto(chests, book, { whose: ANY, ...ALONE })), [2]);
    assert.deepEqual(spots(putInto(chests, book, { whose: 'cora', ...ALONE })), [2], 'and when asked for by name');
    for (const way of ['take', 'put']) assert.deepEqual(useOne(book.ownerOf(found(2)), ALONE, way), { ok: true, note: null });
    assert.deepEqual(poolsFor(chests, book, { whose: 'approved', ...ALONE }).pools, []);
    assert.deepEqual(poolsFor(chests, book, { whose: 'Cora', asked: true }).pools.map(pool => pool.chests.length), [1]);
});

test('what a player said of a chest stands over what a mate tells', () => {
    const { book } = room();
    book.mark(found(2), { owner: 'Alice', by: 'Alice' });
    assert.equal(book.ownerOf(found(2)), 'Alice');
    assert.equal(useOne(book.ownerOf(found(2)), ALONE).ok, false);
    assert.deepEqual(book.matesChests(), []);
    book.mark(found(2), { owner: 'Cora', by: 'Alice' });
    assert.equal(useOne(book.ownerOf(found(2)), ALONE).ok, true, 'Cora\'s, as both say');
    book.mark(found(2), { owner: null });
    assert.equal(useOne(book.ownerOf(found(2)), ALONE).ok, true, 'nobody says otherwise any more');
});

test('a double chest is a mate\'s by either half, and another kind of block at the spot is not', () => {
    const { book } = room({ shared: [found(2, { also: { x: 3, y: 64, z: 0 } })] });
    for (const x of [2, 3]) assert.equal(useOne(book.ownerOf(found(x)), ALONE).ok, true, String(x));
    assert.equal(useOne(book.at(3, 64, 0).owner, ALONE).ok, true);
    assert.equal(book.ownerOf(found(2, { name: 'barrel' })), null);
    assert.equal(book.matesChests().length, 1);
});

test('the bot\'s own chest where a mate\'s stood is its own, and one joined to a mate\'s stays the mate\'s', () => {
    const { book } = room();
    assert.match(chestPlaced(book, chestBlock(2), ALONE), /is noted as your own/);
    assert.equal(book.ownerOf(found(2)), 'me');
    const { book: other } = room();
    const half = { ...chestBlock(1), getProperties: () => ({ facing: 'north', type: 'left' }) };
    assert.equal(chestPlaced(other, half, ALONE), 'The chest you placed at 1, 64, 0 joined the chest next to it. The double chest is still Cora\'s, shared with you, sorted only when asked.');
});

test('a mate\'s chest is saved nowhere, and a book of another dimension knows nothing of it', () => {
    const { book, mates } = room();
    assert.deepEqual(book.toJSON().chests.map(({ owner }) => owner), ['Alice']);
    assert.equal(createChestBook({ scope: NETHER, mates: mates.in(NETHER) }).ownerOf(found(2)), null);
});

test('the model reads whose it is and that it may use it, and may not say otherwise on its own idea', async () => {
    const { bot, room: chests } = fakeChestBot({ chests: { '2,64,0': row('iron_ingot x9'), '4,64,0': row() }, pockets: ['dirt x40'] });
    const { book } = room();
    const env = { book, name: 'Bram', ...ALONE, inView: () => true, nearestBlocks: () => [...chests.chests.keys()].map(id => chests.blockAt(posOf(id))),
        blockAt: (_bot, pos) => chests.blockAt(pos), goTo: (_bot, chest) => chests.goTo(chest), hands: { pauseMs: 0, settleMs: 0 } };
    assert.match(chestsText(bot, 16, env), /- chest at 2, 64, 0: Cora's, shared with you\. Sorted only when asked/);
    assert.equal(chestUseRefusal(bot, found(2), 'take', env), null);
    assert.match(chestUseRefusal(bot, found(4), 'take', env), /is Alice's/);
    assert.equal((await takeFromChestAt(bot, found(2), 'iron_ingot', 2, env)).text, 'Took 2 iron_ingot from the chest at 2, 64, 0, which is Cora\'s, shared with you.');
    assert.match((await fetchHere(bot, 'iron_ingot', 3, env)).text, /^Took 3 iron_ingot:\n- 3 from the chest at 2, 64, 0 \(Cora's, shared with you\)/);
    assert.match((await putAwayHere(bot, 'iron_ingot', 'any', 16, env)).text, /- chest at 2, 64, 0 \(Cora's, shared with you\): iron_ingot 5/);
    assert.match((await putAwayHere(bot, 'dirt', 'shared', 16, env)).text, /- 1 chest of Cora's, shared with you, not used/);
    const refused = 'The chest at 2, 64, 0 is Cora\'s: only Cora or a player can change what is said of it. Ask Cora.';
    assert.equal(markChest(bot, found(2), 'Bram', 'same', env).text, refused);
    assert.match(markChests(bot, 'Cora', 16, 'Bram', 'same', env).text, /^Those chests are Cora's: only a player/);
    assert.equal(markChest(bot, found(2), 'Alice', 'same', { ...env, asked: true, by: 'Alice' }).text,
        'The chest at 2, 64, 0 is now Alice\'s, sorted only when asked. It was Cora\'s, shared with you, sorted only when asked.');
});

// ---- Between the bots ----

/** A MindServer's part, with its bots' sockets: `link(name)` is the bot's end, and `told` what each was pushed. */
function server() {
    const sockets = {}, bots = new Set(), told = {};
    const shared = createSharedChests({ socketOf: name => sockets[name] ?? null, isBot: name => bots.has(name) });
    return {
        shared, told, bots,
        link(name) {
            const here = new EventEmitter(), there = new EventEmitter(), hear = here.emit.bind(here);
            here.emit = (...args) => there.emit(...args);
            sockets[name] = { emit: (event, given) => { (told[name] ??= []).push(given); hear(event, given); } };
            bots.add(name);
            serveSharedChests(there, shared, () => (bots.has(name) ? name : null));
            return here;
        },
        unplug(name) { delete sockets[name]; shared.left(name); },
    };
}

/** A bot with chest sorting, in a room with chests at 2, 4 and 6. */
function player(t, name, socket, { dimension = 'overworld', config = {}, dir = tempDir('shared-chests-') } = {}) {
    const { bot, room: chests } = fakeChestBot({ chests: { '2,64,0': row('iron_ingot x9'), '4,64,0': row(), '6,64,0': row() } });
    const events = new EventEmitter();
    Object.assign(bot, { username: name, worldIdentity: '12345', game: { dimension }, on: events.on.bind(events), off: events.off.bind(events), removeListener: events.off.bind(events), emit: events.emit.bind(events) });
    const agent = { name, bot, clearBotLogs() { bot.output = ''; }, requestInterrupt() {}, handleMessage: turnOf((_source, run) => run()) };
    agent.actions = new ActionManager(agent);
    const storage = installStorage(agent, { bookDir: dir, socket, config: { chest_sorting: true, store_and_fetch: true, share_chests: true, good_neighbor: { protect_chests: true }, ...config },
        deps: { nearestBlocks: () => [...chests.chests.keys()].map(id => chests.blockAt(posOf(id))), blockAt: (_bot, pos) => chests.blockAt(pos), goTo: (_bot, chest) => chests.goTo(chest), inView: () => true, hands: { pauseMs: 0, settleMs: 0 } } });
    bot.emit('spawn');
    t.after(() => kernelOf(agent)?.remove('chest_sorting'));
    const during = (source, fn) => agent.handleMessage(source, fn);
    return { agent, bot, storage, dir, during, owner: x => storage.book().ownerOf(found(x)),
        places: (x, source = 'system') => during(source, () => bot.emit('blockPlaced', null, chestBlock(x))),
        digs: x => bot.emit('diggingCompleted', { name: 'air', position: { x, y: 64, z: 0 } }),
        mayTake: x => during('system', () => ask(bot, CHEST_RULE).refusal(chestBlock(x), 'take') === null) };
}

test('a bot tells its mates of a chest as it puts it down, and takes that back when it digs it up', async t => {
    const mind = server(), cora = player(t, 'Cora', mind.link('Cora')), bram = player(t, 'Bram', mind.link('Bram'));
    assert.equal(await bram.mayTake(2), false);
    await cora.places(2);
    assert.equal(await bram.mayTake(2), true);
    assert.equal(ask(bram.bot, CHEST_OWNERS)(found(2)), 'Cora\'s, shared with you');
    assert.deepEqual(ask(bram.bot, OWN_CHESTS).list().map(({ x, own, by }) => [x, own, by]), [[2, false, 'Cora']]);
    assert.deepEqual(ask(cora.bot, OWN_CHESTS).list().map(({ x, own, by }) => [x, own, by]), [[2, true, null]]);
    cora.digs(2);
    assert.equal(await bram.mayTake(2), false);
});

test('only what a bot put down itself, and not for a player, is shared', async t => {
    const mind = server(), cora = player(t, 'Cora', mind.link('Cora')), bram = player(t, 'Bram', mind.link('Bram'));
    await cora.places(2, 'Alice');
    assert.equal(await bram.mayTake(2), false, 'put down for Alice');
    cora.storage.book().mark(found(4), { owner: 'me' }); // somebody told it so: it did not put that one down
    cora.storage.save();
    assert.equal(await bram.mayTake(4), false);
    await cora.places(6);
    assert.equal(await bram.mayTake(6), true);
    cora.storage.book().mark(found(6), { owner: 'Alice', by: 'Alice' });
    cora.storage.save();
    assert.equal(await bram.mayTake(6), false, 'it turned out to be Alice\'s');
    cora.storage.book().mark(found(6), { owner: 'shared', by: 'Alice' });
    cora.storage.save();
    assert.equal(await bram.mayTake(6), true, 'everyone\'s');
});

test('a bot that comes later hears of them, from a maker that has left too, and one that comes back tells again', async t => {
    const mind = server(), cora = player(t, 'Cora', mind.link('Cora'));
    await cora.places(2);
    mind.unplug('Cora');
    const bram = player(t, 'Bram', mind.link('Bram'));
    assert.equal(await bram.mayTake(2), true);
    mind.shared.clear(); // a MindServer that starts anew knows of none
    player(t, 'Cora', mind.link('Cora'), { dir: cora.dir });
    const late = player(t, 'Dara', mind.link('Dara'));
    assert.equal(await late.mayTake(2), true);
    mind.bots.delete('Cora');
    assert.equal(await player(t, 'Ella', mind.link('Ella')).mayTake(2), false, 'the bot is gone from the MindServer');
});

test('each dimension has its own', async t => {
    const mind = server(), cora = player(t, 'Cora', mind.link('Cora')), bram = player(t, 'Bram', mind.link('Bram'), { dimension: 'the_nether' });
    await cora.places(2);
    assert.equal(await bram.mayTake(2), false);
    bram.bot.game.dimension = 'overworld';
    bram.bot.emit('spawn');
    assert.equal(await bram.mayTake(2), true);
});

test('with the setting off a bot neither tells nor hears, and switched off it takes its chests back', async t => {
    const mind = server(), cora = player(t, 'Cora', mind.link('Cora'));
    const bram = player(t, 'Bram', mind.link('Bram'), { config: { share_chests: false } }), dara = player(t, 'Dara', mind.link('Dara'));
    await cora.places(2);
    await bram.places(4);
    assert.equal(await bram.mayTake(2), false);
    assert.equal(await dara.mayTake(4), false);
    assert.equal(mind.told.Bram, undefined);
    assert.equal(await dara.mayTake(2), true);
    kernelFor(cora.agent).remove('chest_sorting');
    assert.equal(await dara.mayTake(2), false);
});

test('the MindServer passes on only what makes sense, under the name of the bot that said it', () => {
    const mind = server();
    mind.link('Cora'); mind.link('Bram');
    for (const given of [null, 7, {}, { scope: HERE }, { scope: '', chests: [] }, { scope: 'x'.repeat(301), chests: [] }]) assert.equal(mind.shared.told('Cora', given), null);
    mind.shared.told('Bram', { scope: HERE, chests: [] });
    const { chests } = mind.shared.told('Cora', { scope: HERE, chests: [{ x: 1, y: 2, z: 3, name: 'chest', by: 'Alice', also: 'here', more: 1 }, { x: 1.5, y: 2, z: 3, name: 'chest' }, null, { x: 1, y: 2, z: 3 }] });
    assert.deepEqual(chests, [{ by: 'Cora', x: 1, y: 2, z: 3, also: null, name: 'chest' }]);
    assert.deepEqual(mind.told.Bram, [{ scope: HERE, chests }]);
    mind.shared.told('Cora', { scope: HERE, chests: [{ x: 1, y: 2, z: 3, name: 'chest' }] });
    assert.equal(mind.told.Bram.length, 1, 'nothing new');
});
