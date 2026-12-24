// SPDX-License-Identifier: CC0-1.0
// The map's feed under fair play: the map is told what world memory holds, never what the server sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import zlib from 'node:zlib';
import { Feed } from '../../src/agent/topography/feed.js';
import { SeenReporter } from '../../src/agent/topography/seen.js';
import { LoadedColumns } from '../../src/agent/topography/loaded_columns.js';
import { NO_CHUNKS, chunkSourceFor } from '../../src/agent/topography/chunk_source.js';
import { MAP_SOURCE } from '../../src/agent/topography/points.js';
import { SIGHT_RULES } from '../../src/agent/perception/points.js';
import { runTogether } from '../../src/agent/framework/index.js';
import fairPlay from '../../src/agent/fairplay/index.js';
import worldMemory, { MemoryColumns } from '../../src/agent/memory/index.js';
import { openMemory } from '../../src/agent/memory/store.js';
import { recorderOf } from '../../src/agent/memory/handle.js';
import { initModes } from '../../src/agent/modes.js';
import { answer } from '../helpers/slots.js';
import { fixtureWorld, stubBot, NO_BUDGETS } from '../helpers/fixture_world.js';
import { localImportsOf } from '../helpers/local_imports.js';
import { tempDir } from '../helpers/temp_dir.js';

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

/** A map service that only writes down what it is sent. */
function listeningMap() {
    const calls = [];
    const fetchImpl = async (url, init) => {
        const raw = init.headers?.['Content-Encoding'] === 'gzip' ? zlib.gunzipSync(init.body) : init.body;
        calls.push({ url, body: JSON.parse(String(raw)) });
        return { ok: true };
    };
    return { calls, fetchImpl };
}

/** The feed an agent makes, once its modules are set up, on a map that writes down what it is sent. */
function feedOf(agent, { calls, fetchImpl } = listeningMap(), options = {}) {
    const seen = new SeenReporter(agent, { intervalMs: 600000, resyncMs: 0, fetchImpl });
    return { feed: new Feed(agent, { ...options, fetchImpl, seen, source: chunkSourceFor(agent) }), seen, calls };
}

/** An agent under rules of sight, with a world memory filled by hand to feed the map from. */
function setUp() {
    const clock = { now: 100_000 };
    const bot = makeBot();
    const agent = { name: 'Mapper', bot, prompter: { profile: { cartography_enabled: true } } };
    const open = { memory: openMemory({ baseDir: tempDir('map-feed-'), scope: 'world:m/overworld' }) };
    answer(agent, SIGHT_RULES, {});
    answer(agent, MAP_SOURCE, new MemoryColumns({ getMemory: () => open.memory }));
    return { open, bot, memory: open.memory, clock, ...feedOf(agent, undefined, { now: () => clock.now }) };
}

const chunkPosts = calls => calls.filter(call => call.url.endsWith('/chunk_raw'));

/** An agent with a bot in a world: a chest in the open on a stone floor, and diamonds under the floor. */
function agentInWorld({ profile = {} } = {}) {
    const w = fixtureWorld({ min: [-16, -4, -16], max: [16, 16, 16] });
    w.fill('stone', [-16, -2, -16], [16, 0, 16]);
    w.set('chest', 3, 1, 3);
    w.set('diamond_ore', 2, -1, 2);
    const bot = stubBot(w);
    bot._client = new EventEmitter();
    bot.game = { gameMode: 'survival', dimension: 'overworld', minY: -64, height: 384 };
    bot.worldIdentity = 'map';
    bot.chat = () => {};
    bot.entity.onGround = true;
    const agent = {
        name: 'Mapped', bot, task: null, openChat: () => {},
        prompter: { profile: { cartography_enabled: true, ...profile }, getInitModes: () => ({}) },
        actions: { runAction: async () => ({ success: true, text: 'done', message: 'done' }) },
    };
    initModes(agent);
    return agent;
}

/** Sets the modules up on the agent, in the order given, as its start does before the feed is made. */
const setModulesUp = (agent, modules, config) => runTogether(modules, agent, {
    config: { host: 'localhost', port: 1, fair_play: 'off', world_memory: false, ...config },
    memoryDir: tempDir('map-modules-'), perceptionOptions: { ...NO_BUDGETS },
});

test('with fair play off on Java the map gets the chunks the server sent, or the agent\'s own source, world memory on or off', () => {
    for (const world_memory of [false, true]) {
        const agent = agentInWorld();
        setModulesUp(agent, [fairPlay, worldMemory], { world_memory });
        try {
            assert.ok(chunkSourceFor(agent) instanceof LoadedColumns, `the columns the server sent (world_memory ${world_memory})`);
            agent.feedSource = { watch: () => () => {}, columns: () => [], serialize: () => null };
            assert.equal(chunkSourceFor(agent), agent.feedSource);
        } finally { agent.bot.emit('end'); }
    }
});

test('under fair play the map is fed from memory, whichever module is set up first and whatever source the agent has', () => {
    for (const modules of [[fairPlay, worldMemory], [worldMemory, fairPlay]]) {
        const agent = agentInWorld();
        agent.feedSource = new LoadedColumns();
        setModulesUp(agent, modules, { fair_play: 'strict', world_memory: true });
        try { assert.ok(chunkSourceFor(agent) instanceof MemoryColumns, modules.map(module => module.name).join(', ')); }
        finally { agent.bot.emit('end'); }
    }
});

test('on Bedrock the map is fed from memory with fair play off too, as the stock source reads only Java\'s chunks', () => {
    const agent = agentInWorld({ profile: { minecraft_edition: 'bedrock' } });
    setModulesUp(agent, [fairPlay, worldMemory], { world_memory: true });
    try { assert.ok(chunkSourceFor(agent) instanceof MemoryColumns); }
    finally { agent.bot.emit('end'); }
});

// With nobody to say what the bot has seen, the map is told nothing: what the server sent is never the way out.
for (const [what, profile, config] of [
    ['under fair play', {}, { fair_play: 'strict' }],
    ['on Bedrock with fair play off', { minecraft_edition: 'bedrock' }, {}],
]) {
    test(`with world memory off, nothing at all is sent ${what}`, async () => {
        const agent = agentInWorld({ profile });
        const { bot } = agent;
        agent.feedSource = new LoadedColumns();
        setModulesUp(agent, [fairPlay, worldMemory], config);
        let rawReads = 0;
        bot.world = { ...bot.world, getColumn: () => { rawReads++; return null; }, getColumns: () => { rawReads++; return [{ chunkX: 0, chunkZ: 0 }]; } };
        const { feed, seen, calls } = feedOf(agent);
        assert.equal(feed.source, NO_CHUNKS);
        feed.attach(bot);
        try {
            bot.emit('chunkColumnLoad', { x: 0, z: 0 });
            bot.emit('blockUpdate', { stateId: 1 }, { stateId: 2, position: { x: 2, y: -1, z: 2 } });
            feed._resync();
            await drain(feed);
            await seen.flush();
            assert.equal(chunkPosts(calls).length, 0);
            assert.deepEqual(calls.flatMap(call => call.body.chunks ?? []), [], 'nor is the map told of a chunk the bot has loaded');
            assert.equal(rawReads, 0, 'the server\'s chunks were never read');
        } finally { bot.emit('end'); }
    });
}

test('with fair play and world memory set up as at a start, the map is told what the bot saw and not what is buried', async () => {
    const agent = agentInWorld();
    setModulesUp(agent, [fairPlay, worldMemory], { fair_play: 'custom', fair_play_custom: { fov_degrees: 360 }, world_memory: true });
    const { feed, calls } = feedOf(agent);
    feed.attach(agent.bot);
    try {
        recorderOf(agent).tick({ budgetMs: Infinity });
        feed.source.follow();
        await drain(feed);
        const names = new Set(chunkPosts(calls).flatMap(call => call.body.chunks).flatMap(chunk => chunk.sections).flatMap(section => section.palette));
        assert.ok(names.has('minecraft:chest'), [...names].join(', '));
        assert.ok(!names.has('minecraft:diamond_ore'), 'never seen, never told');
    } finally { agent.bot.emit('end'); }
});

test('an agent makes its map feed once its modules are set up, and imports nothing of world memory', () => {
    const agent = readFileSync('src/agent/agent.js', 'utf8');
    assert.ok(agent.indexOf('startModules(this, modules)') < agent.indexOf('chunkSourceFor(this)'), 'before that no rules of sight are in force, and the server\'s chunks would be sent');
    assert.ok(!localImportsOf('src/agent/agent.js').some(file => file.startsWith('src/agent/memory/')));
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
    const { open, bot, feed, memory, calls, clock } = setUp();
    memory.cells.write(3, 64, 3, 'grass_block');
    feed.attach(bot);
    feed.source.follow();
    await drain(feed);
    assert.equal(chunkPosts(calls).length, 1);
    const nether = openMemory({ baseDir: tempDir('map-feed-'), scope: 'world:m/the_nether' });
    nether.cells.write(5, 64, 5, 'netherrack');
    open.memory = nether;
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
