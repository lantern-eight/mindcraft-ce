// SPDX-License-Identifier: CC0-1.0
// Fair-play code runner: code the model writes may only steer the player the way a person could.
//
// Today `!newAction` code gets the raw mineflayer bot, and `executeCode` / generated augments run with
// full host access. The runner hands generated code a fair facade instead: snapshots to read, normal
// player inputs, and world actions that go through perception and guards. These tests use a stub
// "real" bot that records what reaches it, so each test can prove a cheat never got through.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { createCodeRunner } from '../../src/agent/fairplay/code_runner.js';
import { createFairBot } from '../../src/agent/fairplay/fair_bot.js';
import { makeChatGuard } from '../../src/agent/fairplay/chat_guard.js';
import { resolvePolicy } from '../../src/agent/fairplay/policy.js';

function stubWorld() {
    // Blocks the bot's perception knows about (seen or touched). Anything else is unknown to it.
    const known = new Map();
    const addBlock = (name, x, y, z, type = 1) => known.set(`${x},${y},${z}`,
        { name, type, stateId: type, metadata: 0, displayName: name, position: new Vec3(x, y, z), hardness: 1, diggable: true, boundingBox: 'block' });
    addBlock('oak_log', 2, 64, 0, 46);
    addBlock('chest', 0, 64, 3, 54);
    return { known, addBlock };
}

function stubBot() {
    const calls = [];
    const record = name => (...args) => { calls.push([name, ...args]); return Promise.resolve(); };
    const zombie = { id: 7, name: 'zombie', type: 'hostile', displayName: 'Zombie', position: new Vec3(4, 64, 0), velocity: new Vec3(0, 0, 0), yaw: 0, pitch: 0, height: 1.95, width: 0.6, onGround: true, isValid: true, metadata: [{ secret: 'mob health 17' }] };
    const hidden = { id: 8, name: 'creeper', type: 'hostile', position: new Vec3(20, 40, 0), height: 1.7 };
    const bot = {
        username: 'Fairy', version: '1.21.11', calls, output: '', interrupt_code: false,
        entity: { id: 1, position: new Vec3(0.5, 64, 0.5), velocity: new Vec3(0, 0, 0), yaw: 0, pitch: 0, onGround: true, height: 1.8, width: 0.6 },
        health: 20, food: 18, foodSaturation: 5, oxygenLevel: 20,
        game: { gameMode: 'survival', dimension: 'overworld', difficulty: 'normal' },
        time: { timeOfDay: 1000, day: 3, isDay: true },
        entities: { 7: zombie, 8: hidden },
        players: { Fairy: { username: 'Fairy', entity: null }, Alex: { username: 'Alex', entity: null } },
        inventory: {
            items: () => [{ name: 'oak_planks', type: 23, count: 12, slot: 36, metadata: 0, displayName: 'Oak Planks', stackSize: 64 }],
            slots: [], emptySlotCount: () => 30,
        },
        heldItem: null,
        _client: { write: record('_client.write') },
        world: { getBlock: () => { throw new Error('raw world read'); } },
        creative: { setInventorySlot: record('creative') },
        modes: { setOn: record('modes.setOn'), isOn: () => false },
        findBlocks: () => { throw new Error('raw findBlocks reached'); },
        nearestEntity: () => { throw new Error('raw nearestEntity reached'); },
        chat: msg => { calls.push(['chat', msg]); },
        whisper: (user, msg) => { calls.push(['whisper', user, msg]); },
        dig: record('dig'), placeBlock: record('placeBlock'), activateBlock: record('activateBlock'),
        attack: (e) => { calls.push(['attack', e]); }, equip: record('equip'), consume: record('consume'),
        setControlState: (c, s) => { calls.push(['control', c, s]); }, clearControlStates: () => calls.push(['clear']),
        lookAt: record('lookAt'), look: record('look'), waitForTicks: record('waitForTicks'),
    };
    return { bot, zombie, hidden };
}

function setup({ guard, cheatOn = false } = {}) {
    const { bot, zombie, hidden } = stubBot();
    const { known, addBlock } = stubWorld();
    const perceived = new Set([zombie.id]); // the creeper is behind a wall
    const perception = {
        blockAt: pos => known.get(`${Math.floor(pos.x)},${Math.floor(pos.y)},${Math.floor(pos.z)}`) ?? null,
        findBlocks: ({ matching, count = 1 }) => [...known.values()]
            .filter(b => typeof matching === 'function' ? matching(b) : [].concat(matching).includes(b.type))
            .slice(0, count).map(b => b.position),
        entities: () => Object.values(bot.entities).filter(e => perceived.has(e.id)),
    };
    const skillCalls = [];
    const skills = {
        collectBlock: async (b, type, num) => { skillCalls.push(['collectBlock', b, type, num]); return true; },
        attackEntity: async (b, entity) => { skillCalls.push(['attackEntity', b, entity]); return true; },
        collectBlockResult: async () => ({ status: 'ok', text: 'Broke 1/1', code: null, data: { gains: { oak_log: 1 } } }),
    };
    const world = {
        getNearestBlock: (b, name) => { skillCalls.push(['getNearestBlock', b, name]); return known.get('2,64,0'); },
        getPosition: b => b.entity.position,
        getNearestBlocksWhere: (b, predicate) => [...known.values()].filter(block => predicate(block)),
    };
    const log = (b, message) => { b.output += message + '\n'; };
    const runner = createCodeRunner({
        realBot: bot, skills, world, log, Vec3, perception,
        guard, isCheatOn: () => cheatOn,
        chatGuard: makeChatGuard(resolvePolicy({ fair_play: 'strict' })),
    });
    // A function body run as CE's runners run code: `src` is a function of the bot and then plain values.
    const source = (body, names = []) => `(async (bot${names.map(n => ', ' + n).join('')}) => {\n${body}\n})`;
    const run = (body, ...params) => runner.runner.compile(source(body, params.map(p => p[0]))).main(...params.map(p => p[1]));
    return { bot, runner, run, source, skillCalls, perceived, addBlock, zombie, hidden };
}

test('a slash command from generated code is refused and never reaches the real bot', async () => {
    const { bot, run } = setup();
    await assert.rejects(run(`bot.chat('/give @s diamond 64');`), /Slash commands are off/);
    await assert.rejects(run(`bot.chat('done\\n/op Fairy');`), /would have run \/op/);
    await assert.rejects(run(`bot.chat(' /give @s tnt');`), /Slash commands are off/);
    // A slash where the chat is cut is sent as chat, with one that runs nothing.
    await run(`bot.chat('hello'); bot.whisper('Alex', 'hi'); bot.chat('a'.repeat(256) + '/give @s tnt');`);
    assert.deepEqual(bot.calls.filter(c => c[0] === 'chat' || c[0] === 'whisper'),
        [['chat', 'hello'], ['whisper', 'Alex', 'hi'], ['chat', 'a'.repeat(256) + '∕give @s tnt']]);
});

test('using the held item from generated code hands back what the real bot says, a refusal included', async () => {
    const { bot, run } = setup();
    bot.activateItem = offHand => { bot.calls.push(['activateItem', offHand]); return 'used'; };
    assert.equal(await run('return bot.activateItem();'), 'used');
    assert.deepEqual(bot.calls.at(-1), ['activateItem', false]);
    // A rule on the real bot that refuses the use (good-neighbor's, for lava near a build) reaches the code.
    bot.activateItem = () => { throw Object.assign(new Error('Using lava_bucket at 2, 63, 0 refused'), { code: 'good_neighbor' }); };
    await assert.rejects(run('bot.activateItem();'), /Using lava_bucket at 2, 63, 0 refused/);
});

test('the raw protocol client, world, creative inventory and modes are not on the facade', async () => {
    const { run } = setup();
    const kinds = await run(`return [typeof bot._client, typeof bot.world, typeof bot.creative, typeof bot.modes,
        typeof bot.physics, typeof bot.on, typeof bot.findBlocks];`);
    assert.deepEqual(kinds, ['undefined', 'undefined', 'undefined', 'undefined', 'undefined', 'undefined', 'function']);
});

test('writing the bot position does nothing to the real bot (snapshots are frozen)', async () => {
    const { bot, run } = setup();
    await assert.rejects(run(`bot.entity.position.x = 100;`), TypeError);
    await assert.rejects(run(`bot.entity.position = new Vec3(100, 64, 0);`), TypeError);
    assert.equal(bot.entity.position.x, 0.5);
});

test('generated code cannot rewrite vector math that the guards rely on', async () => {
    const { run } = setup();
    await assert.rejects(run(`Object.getPrototypeOf(bot.entity.position).distanceTo = () => 0;`), TypeError);
    assert.notEqual(new Vec3(0, 0, 0).distanceTo(new Vec3(3, 4, 0)), 0);
});

test('searches answer only from perception; raw searches are never called', async () => {
    const { run } = setup();
    const found = await run(`return bot.findBlocks({ matching: b => b.name === 'oak_log', maxDistance: 64, count: 5 })
        .map(p => [p.x, p.y, p.z]);`);
    assert.deepEqual(found, [[2, 64, 0]]);
    assert.equal(await run(`return bot.blockAt(new Vec3(9, 9, 9));`), null, 'unknown cells read as null');
    const seen = await run(`return Object.values(bot.entities).map(e => e.name);`);
    assert.deepEqual(seen, ['zombie'], 'the creeper behind the wall is not listed');
    assert.equal(await run(`return bot.nearestEntity(e => e.name === 'creeper');`), null);
});

test('entity snapshots carry what a player can see, not hidden metadata like mob health', async () => {
    const { run } = setup();
    const keys = await run(`return Object.keys(bot.nearestEntity(e => e.name === 'zombie')).sort();`);
    assert.ok(!keys.includes('metadata'));
    assert.ok(keys.includes('position') && keys.includes('name'));
});

test('host globals, dynamic import and the agent are unreachable', async () => {
    const { run, runner, source } = setup();
    const kinds = await run(`return [typeof process, typeof require, typeof agent, typeof globalThis.process,
        typeof setTimeout];`);
    assert.deepEqual(kinds, ['undefined', 'undefined', 'undefined', 'undefined', 'undefined']);
    assert.throws(() => runner.runner.compile(source(`await import('fs');`)), /import/i);
});

test('skills still work: they receive the real bot, and snapshots turn back into live objects', async () => {
    const { bot, run, skillCalls, zombie } = setup();
    assert.equal(await run(`return await skills.collectBlock(bot, 'oak_log', 1);`), true);
    assert.equal(skillCalls[0][1], bot, 'the skill got the real bot, not the facade');
    await run(`const z = bot.nearestEntity(e => e.name === 'zombie'); return await skills.attackEntity(bot, z);`);
    assert.equal(skillCalls[1][2], zombie, 'the snapshot was swapped for the live entity');
    const result = await run(`return await skills.collectBlockResult(bot, 'oak_log', 1);`);
    assert.equal(result.data.gains.oak_log, 1);
    assert.ok(Object.isFrozen(result), 'results come back as frozen copies');
});

test('world functions get the real bot and return snapshots', async () => {
    const { bot, run, skillCalls } = setup();
    const name = await run(`const b = world.getNearestBlock(bot, 'oak_log'); return [b.name, b.position.x, Object.isFrozen(b)];`);
    assert.deepEqual(name, ['oak_log', 2, true]);
    assert.equal(skillCalls[0][1], bot);
});

test('predicates passed to world functions receive snapshots, never live objects', async () => {
    const { run } = setup();
    const result = await run(`
        let stashed = null;
        const found = world.getNearestBlocksWhere(bot, b => { stashed = b; return b.name === 'oak_log'; });
        return [found.map(b => b.name), Object.isFrozen(stashed), typeof stashed.getProperties];`);
    assert.deepEqual(result, [['oak_log'], true, 'undefined']);
});

test('world actions need a perceived target', async () => {
    const { bot, run, perceived, zombie } = setup();
    await run(`await bot.dig(bot.blockAt(new Vec3(2, 64, 0)));`);
    assert.equal(bot.calls.find(c => c[0] === 'dig')[1].name, 'oak_log');
    await assert.rejects(run(`await bot.dig({ position: new Vec3(5, 40, 5) });`), /haven't seen/);
    await assert.rejects(run(`await bot.attack({ id: 8 });`), /can't see/, 'the hidden creeper cannot be targeted by id');
    perceived.delete(zombie.id);
    await assert.rejects(run(`await bot.attack({ id: 7 });`), /can't see/, 'a mob that went out of sight cannot be hit');
});

test('guards (reach, good neighbor) see every world action and can refuse it', async () => {
    const seen = [];
    const { bot, run } = setup({ guard: (action, target) => {
        seen.push([action, target.name]);
        if (target.name === 'chest') throw new Error('That chest is protected.');
    } });
    await run(`await bot.dig(bot.blockAt(new Vec3(2, 64, 0)));`);
    await assert.rejects(run(`await bot.activateBlock(bot.blockAt(new Vec3(0, 64, 3)));`), /protected/);
    assert.deepEqual(seen, [['dig', 'oak_log'], ['activate', 'chest']]);
    assert.equal(bot.calls.some(c => c[0] === 'activateBlock'), false);
});

test('player inputs pass through, with control names checked', async () => {
    const { bot, run } = setup();
    await run(`bot.setControlState('forward', true); bot.clearControlStates(); await bot.lookAt(new Vec3(1, 65, 1));`);
    assert.deepEqual(bot.calls.filter(c => c[0] === 'control'), [['control', 'forward', true]]);
    await assert.rejects(run(`bot.setControlState('fly', true);`), /Unknown control/);
});

test('skills refuse to run while cheat mode is on', async () => {
    const { run, skillCalls } = setup({ cheatOn: true });
    await assert.rejects(run(`await skills.collectBlock(bot, 'oak_log', 1);`), /cheat mode/);
    assert.equal(skillCalls.length, 0);
});

test('log(bot, ...) writes to the real bot output', async () => {
    const { bot, run } = setup();
    await run(`log(bot, 'hello from code'); console.log('and console');`);
    assert.match(bot.output, /hello from code/);
    assert.match(bot.output, /and console/);
});

test('an object the code prints is told by what is in it', async () => {
    const { bot, run } = setup();
    await run(`log(bot, 'counts:', { oak_log: 3 }); console.log('at', new Vec3(1, 2, 3), ['a', { b: 1 }]);`);
    assert.match(bot.output, /counts: \{"oak_log":3\}/);
    assert.match(bot.output, /at \(1, 2, 3\) \["a",\{"b":1\}\]/);
});

test('each compiled snippet gets a fresh compartment, so code cannot leave traps for later code', async () => {
    const { run } = setup();
    await run(`globalThis.trap = 1;`);
    assert.equal(await run(`return typeof globalThis.trap;`), 'undefined');
});

test('inputs are passed by position after the bot, and only plain values', async () => {
    const { run, runner, source } = setup();
    assert.equal(await run(`return count * 2;`, ['count', 21]), 42);
    await assert.rejects(runner.runner.compile(source('return 1;', ['x'])).main({ live: true }), /only plain values/);
    assert.equal(runner.runner.compile(source('return 1;')).unwrap('thrown'), 'thrown', 'nothing to unwrap');
});

test('an entity the game data gives no size is still handed over as a snapshot, without its metadata', () => {
    const { bot } = setup(); // locks the realm down, which the facade's freezing needs
    const { toSafe, isSnapshot } = createFairBot(bot, { Vec3, perception: { blockAt: () => null, findBlocks: () => [], entities: () => [] } });
    // A dropped item on Bedrock: its height and width are null in the game data.
    const drop = { id: 9, name: 'item', type: 'other', position: new Vec3(1, 64, 1), velocity: new Vec3(0, 0, 0), height: null, width: null, metadata: { flags: {} } };
    const snapshot = toSafe(drop);
    assert.ok(isSnapshot(snapshot));
    assert.equal(snapshot.name, 'item');
    assert.equal(snapshot.metadata, undefined);
});

test('results that refer back to themselves come back as finite copies, each shared object copied once', () => {
    const { bot } = setup(); // also locks the realm down, which the facade's freezing needs
    const { toSafe } = createFairBot(bot, { Vec3, perception: { blockAt: () => null, findBlocks: () => [], entities: () => [] } });
    // A skill result that holds its own parent and shares one object between two fields.
    const shared = { name: 'oak_log' };
    const result = { status: 'ok', a: shared, b: shared };
    result.self = result;
    // Twenty nodes that each point at all twenty: copied once per route, up to the depth limit, this
    // was 20^6 copies. Copied once each, it is twenty.
    const web = Array.from({ length: 20 }, (_, i) => ({ i }));
    for (const node of web) node.all = web;
    result.web = web;
    const started = Date.now();
    const copy = toSafe(result);
    assert.ok(Date.now() - started < 500, 'the copy finishes quickly');
    assert.equal(copy.status, 'ok');
    assert.equal(copy.a, copy.b, 'one shared object, one copy');
    assert.equal(copy.a.name, 'oak_log');
    assert.equal(copy.self, undefined, 'a loop back to the object being copied is dropped');
    assert.equal(copy.web.length, 20);
    assert.equal(copy.web[3].i, 3);
    assert.ok(Object.isFrozen(copy) && Object.isFrozen(copy.web[3]));
});
