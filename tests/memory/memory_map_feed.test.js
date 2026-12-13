// SPDX-License-Identifier: CC0-1.0
// The map's feed under fair play: the map is told what world memory holds, never what the server sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Feed } from '../../src/agent/topography/feed.js';
import { SeenReporter } from '../../src/agent/topography/seen.js';
import { LoadedColumns } from '../../src/agent/topography/loaded_columns.js';
import { MemoryColumns, feedFor } from '../../src/agent/memory/map_feed.js';
import { openMemory } from '../../src/agent/memory/store.js';
import { STORE } from '../../src/agent/memory/handle.js';

const settle = (ms = 5) => new Promise(resolve => setTimeout(resolve, ms));
async function drain(feed) {
    for (let i = 0; i < 100 && (feed.queue.size || feed.inflight || feed.pumpScheduled); i++) await settle();
    await settle();
}

/** A bot whose loaded world must never be read: every chunk in it holds diamonds behind stone. */
function makeBot() {
    const bot = new EventEmitter();
    bot.username = 'Mapper';
    bot.game = { dimension: 'overworld', minY: -64, height: 384 };
    bot.entity = { position: { x: 8, y: 65, z: 8 } };
    bot.rawReads = 0;
    bot.world = {
        getColumn: () => { bot.rawReads++; throw new Error('the raw world was read'); },
        getColumns: () => { bot.rawReads++; return [{ chunkX: 0, chunkZ: 0 }, { chunkX: 1, chunkZ: 0 }]; },
    };
    return bot;
}

/** The blocks of one section as the map gets them: cell name by x, y, z. */
function cellsOf(section) {
    const data = Buffer.from(section.data, 'base64');
    return (x, y, z) => section.palette[data.readUInt16LE(2 * ((y & 15) * 256 + (z & 15) * 16 + (x & 15)))];
}

function setUp({ memory = true } = {}) {
    const calls = [];
    const fetchImpl = async (url, init) => {
        const raw = init.headers?.['Content-Encoding'] === 'gzip' ? zlib.gunzipSync(init.body) : init.body;
        calls.push({ url, body: JSON.parse(String(raw)) });
        return { ok: true };
    };
    const clock = { now: 100_000 };
    const agent = { name: 'Mapper', prompter: { profile: { cartography_enabled: true, fair_play: 'strict' } } };
    const opened = memory ? openMemory({ baseDir: mkdtempSync(path.join(tmpdir(), 'map-feed-')), scope: 'world:m/overworld' }) : null;
    agent.worldMemory = { [STORE]: opened };
    const seen = new SeenReporter(agent, { intervalMs: 600000, resyncMs: 0, fetchImpl });
    const feed = feedFor(agent, { fetchImpl, now: () => clock.now, seen });
    const bot = makeBot();
    agent.bot = bot;
    return { agent, bot, feed, seen, memory: opened, calls, clock };
}

const chunkPosts = calls => calls.filter(call => call.url.endsWith('/chunk_raw'));

test('fair play off on Java keeps Mindcraft-CE\'s feed; on, the map is fed from memory', () => {
    const off = feedFor({ name: 'a', prompter: { profile: { fair_play: 'off' } } });
    assert.equal(off.constructor, Feed);
    assert.ok(off.source instanceof LoadedColumns, 'the columns the server sent');
    const on = feedFor({ name: 'b', prompter: { profile: { fair_play: 'strict' } } });
    assert.equal(on.constructor, Feed);
    assert.ok(on.source instanceof MemoryColumns);
});

test('with fair play off, the agent\'s own source feeds the map; under fair play memory does all the same', () => {
    const own = { watch: () => () => {}, columns: () => [], serialize: () => null };
    const off = feedFor({ name: 'a', feedSource: own, prompter: { profile: { fair_play: 'off' } } });
    assert.equal(off.source, own);
    const on = feedFor({ name: 'b', feedSource: own, prompter: { profile: { fair_play: 'strict' } } });
    assert.ok(on.source instanceof MemoryColumns);
});

test('on Bedrock the map is fed from memory with fair play off too, as the stock feed reads only Java\'s chunks', () => {
    const bedrock = feedFor({ name: 'c', prompter: { profile: { fair_play: 'off', minecraft_edition: 'bedrock' } } });
    assert.ok(bedrock.source instanceof MemoryColumns);
});

test('the map gets what memory holds round the bot, unseen cells as air, and never a raw chunk', async () => {
    const { bot, feed, seen, memory, calls } = setUp();
    memory.cells.write(3, 63, 3, 'stone');
    memory.cells.write(3, 64, 3, 'grass_block');
    memory.cells.write(20, 64, 3, 'oak_log');            // the next chunk east
    feed.attach(bot);
    feed.source.follow();
    await drain(feed);
    const chunks = chunkPosts(calls).flatMap(call => call.body.chunks);
    assert.deepEqual(chunks.map(chunk => [chunk.cx, chunk.cz]).sort(), [[0, 0], [1, 0]]);
    const home = chunks.find(chunk => chunk.cx === 0);
    assert.deepEqual([home.min_y, home.height], [-64, 384]);
    assert.deepEqual(home.sections.map(section => section.y), [3, 4], 'only the sections memory has');
    const at = cellsOf(home.sections.find(section => section.y === 4));
    assert.equal(at(3, 64, 3), 'minecraft:grass_block');
    assert.equal(at(3, 65, 3), 'minecraft:air', 'never seen: air');
    assert.equal(cellsOf(home.sections[0])(3, 63, 3), 'minecraft:stone');
    assert.equal(bot.rawReads, 0, 'the server\'s chunks were never read');
    // The map's seen list holds the columns sent.
    assert.deepEqual(seen.loadedKeys('minecraft:overworld').sort(), ['0,0', '1,0']);
    bot.emit('end');
});

test('a change to what memory holds is sent again, after the wait the stock feed keeps between sends', async () => {
    const { bot, feed, memory, calls, clock } = setUp();
    memory.cells.write(3, 64, 3, 'grass_block');
    feed.attach(bot);
    feed.source.follow();
    await drain(feed);
    assert.equal(chunkPosts(calls).length, 1);
    memory.cells.write(3, 65, 3, 'oak_planks');           // someone built there, and the bot saw it
    clock.now += 2500;
    feed._tick();
    await drain(feed);
    assert.equal(chunkPosts(calls).length, 1, 'too soon after the last send: it waits');
    clock.now += 5000;
    feed._tick();
    await drain(feed);
    assert.equal(chunkPosts(calls).length, 2);
    const at = cellsOf(chunkPosts(calls)[1].body.chunks[0].sections[0]);
    assert.equal(at(3, 65, 3), 'minecraft:oak_planks');
    memory.cells.sawEmpty(4, 64, 3);                      // nothing new to tell
    clock.now += 10000;
    feed._tick();
    await drain(feed);
    assert.equal(chunkPosts(calls).length, 2);
    assert.equal(bot.rawReads, 0);
    bot.emit('end');
});

test('with world memory off, nothing at all is sent under fair play', async () => {
    const { bot, feed, calls } = setUp({ memory: false });
    feed.attach(bot);
    feed.source.follow();
    feed._resync();
    await drain(feed);
    assert.equal(chunkPosts(calls).length, 0);
    assert.equal(bot.rawReads, 0);
    bot.emit('end');
});

test('a column that leaves the bot\'s loaded area leaves the map\'s seen list', async () => {
    const { bot, feed, seen, memory } = setUp();
    memory.cells.write(3, 64, 3, 'grass_block');
    feed.attach(bot);
    feed.source.follow();
    await drain(feed);
    assert.deepEqual(seen.loadedKeys('minecraft:overworld'), ['0,0']);
    bot.emit('chunkColumnUnload', { x: 0, z: 0 });
    assert.deepEqual(seen.loadedKeys('minecraft:overworld'), []);
    bot.emit('end');
});

test('a column memory first learns of goes to the map on the next tick, whole', async () => {
    const { bot, feed, seen, memory, calls } = setUp();
    memory.cells.write(3, 64, 3, 'grass_block');
    feed.attach(bot);
    feed.source.follow();
    await drain(feed);
    assert.equal(chunkPosts(calls).length, 1);
    // The bot looks east into a chunk it knew nothing of; the cells come in over a moment.
    memory.cells.write(20, 64, 3, 'stone');
    memory.cells.write(21, 64, 3, 'oak_log');
    await drain(feed);
    assert.equal(chunkPosts(calls).length, 1, 'not cell by cell');
    feed.source.follow();
    await drain(feed);
    const sent = chunkPosts(calls).slice(1).flatMap(call => call.body.chunks);
    assert.deepEqual(sent.map(chunk => [chunk.cx, chunk.cz]), [[1, 0]]);
    const at = cellsOf(sent[0].sections[0]);
    assert.equal(at(20, 64, 3), 'minecraft:stone');
    assert.equal(at(21, 64, 3), 'minecraft:oak_log');
    assert.deepEqual(seen.loadedKeys('minecraft:overworld').sort(), ['0,0', '1,0']);
    assert.equal(bot.rawReads, 0);
    bot.emit('end');
});

test('a new memory, as in another dimension, is sent round the bot afresh', async () => {
    const { agent, bot, feed, memory, calls, clock } = setUp();
    memory.cells.write(3, 64, 3, 'grass_block');
    feed.attach(bot);
    feed.source.follow();
    await drain(feed);
    assert.equal(chunkPosts(calls).length, 1);
    const nether = openMemory({ baseDir: mkdtempSync(path.join(tmpdir(), 'map-feed-')), scope: 'world:m/the_nether' });
    nether.cells.write(5, 64, 5, 'netherrack');
    agent.worldMemory[STORE] = nether;
    bot.game.dimension = 'the_nether';
    bot.emit('respawn');
    clock.now += 6000;
    feed.source.follow();
    await drain(feed);
    const sent = chunkPosts(calls).at(-1).body;
    assert.equal(sent.dimension, 'minecraft:the_nether');
    assert.equal(cellsOf(sent.chunks[0].sections[0])(5, 64, 5), 'minecraft:netherrack');
    bot.emit('end');
});
