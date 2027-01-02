// SPDX-License-Identifier: CC0-1.0
// The lava reflex: which way out of a pool it picks, from the blocks the bot knows, and when the mode acts.
// Blocks come from a map, as they would from the bot's world queries.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lavaExit, inLava, createLavaEscape, keysToward } from '../../src/agent/reflexes/lava_escape.js';
import { WORLD_QUERIES } from '../../src/agent/library/world_queries.js';
import { answer } from '../helpers/slots.js';

// Stone with its top at y 63, air above, and whatever `cells` changes. "x,y,z" -> name; null means the bot
// doesn't know that cell.
function world(cells = {}) {
    return pos => {
        const key = `${pos.x},${pos.y},${pos.z}`;
        if (key in cells) return cells[key] === null ? null : { name: cells[key], boundingBox: /air|lava|fire|water/.test(cells[key]) ? 'empty' : 'block' };
        return pos.y <= 63 ? { name: 'stone', boundingBox: 'block' } : { name: 'air', boundingBox: 'empty' };
    };
}
// A pool three by three, `depth` deep, cut into the stone: x 0 to 2, z -1 to 1, its surface at y 63.
function pool(depth = 1, more = {}) {
    const cells = {};
    for (let x = 0; x <= 2; x++) for (let z = -1; z <= 1; z++) for (let y = 64 - depth; y <= 63; y++) cells[`${x},${y},${z}`] = 'lava';
    return world({ ...cells, ...more });
}

test('at the edge of a pool, the way out is the rim right beside the bot, a block up', () => {
    const exit = lavaExit(pool(), { x: 0.5, y: 63, z: 0.5 });
    assert.deepEqual({ x: exit.x, y: exit.y, z: exit.z }, { x: -1, y: 64, z: 0 });
});

test('in the middle of a pool, the way out is across the lava to the nearest rim', () => {
    const exit = lavaExit(pool(), { x: 1.5, y: 63, z: 0.5 });
    assert.equal(exit.y, 64);
    assert.equal(Math.abs(exit.x - 1) + Math.abs(exit.z), 2, `two cells out, straight: ${JSON.stringify(exit)}`);
});

test('at the bottom of a pool two deep, the way out is the rim two blocks up', () => {
    const exit = lavaExit(pool(2), { x: 0.5, y: 62, z: 0.5 });
    assert.deepEqual({ x: exit.x, y: exit.y, z: exit.z }, { x: -1, y: 64, z: 0 });
});

test('a rim with fire on it, or lava running over it, is no way out', () => {
    const exit = lavaExit(pool(1, { '-1,64,0': 'fire' }), { x: 0.5, y: 63, z: 0.5 });
    assert.notDeepEqual({ x: exit.x, z: exit.z }, { x: -1, z: 0 });
    assert.ok(!(exit.x === -1 && exit.z === 0));
});

test('ground the bot knows beats ground it doesn\'t, and unknown ground is still a way out when nothing else is', () => {
    const unknownWest = { '-1,64,0': null, '-1,65,0': null };
    const exit = lavaExit(pool(1, unknownWest), { x: 0.5, y: 63, z: 0.5 });
    assert.ok(!(exit.x === -1 && exit.z === 0), `a known rim is taken: ${JSON.stringify(exit)}`);
    // Walled in on every side but one the bot doesn't know.
    const cells = {};
    for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (const y of [64, 65, 66]) cells[`${x},${y},${z}`] = 'stone';
    cells['0,64,0'] = 'air'; cells['0,65,0'] = 'air'; cells['0,63,0'] = 'lava';
    cells['1,64,0'] = null; cells['1,65,0'] = null;
    const blind = lavaExit(world(cells), { x: 0.5, y: 63, z: 0.5 });
    assert.deepEqual({ x: blind.x, y: blind.y, z: blind.z }, { x: 1, y: 64, z: 0 });
});

test('with stone over its head, the bot doesn\'t climb the rim beside it, but crosses to one it can climb', () => {
    const exit = lavaExit(pool(1, { '0,65,0': 'stone' }), { x: 0.5, y: 63, z: 0.5 });
    assert.ok(exit, 'a way out');
    assert.ok(!(exit.x === -1 && exit.z === 0), JSON.stringify(exit));
});

test('a lake wider than it looks across has no way out within reach', () => {
    const cells = {};
    for (let x = -5; x <= 5; x++) for (let z = -5; z <= 5; z++) cells[`${x},63,${z}`] = 'lava';
    assert.equal(lavaExit(world(cells), { x: 0.5, y: 63, z: 0.5 }), null);
});

test('in lava means the feet or the head in it', () => {
    assert.equal(inLava(pool(), { x: 0.5, y: 63, z: 0.5 }), true);
    assert.equal(inLava(pool(), { x: -0.5, y: 64, z: 0.5 }), false);
    assert.equal(inLava(world({ '0,65,0': 'lava' }), { x: 0.5, y: 64, z: 0.5 }), true, 'lava pouring on the head');
});

// A bot standing in a pool, for the mode. What it believes of each cell is what the map holds.
function botIn(cells, { items = [], gameMode = 'survival' } = {}) {
    const bot = {
        entity: { position: { x: 0.5, y: 63, z: 0.5, offset() { return this; } } },
        blockAt: cells, game: { gameMode },
        inventory: { items: () => items.map(name => ({ name })) },
        modes: { behavior_log: '', flushBehaviorLog() { return ''; } },
    };
    answer(bot, WORLD_QUERIES, { believedAt: (_bot, pos) => cells(pos) });
    return bot;
}
function agentFor(bot) {
    const ran = [];
    return {
        bot, ran, shut_up: true, isIdle: () => true,
        actions: { currentActionLabel: '', async runAction(label, fn, { why }) { ran.push(label); ran.why = why; await fn(); return {}; } },
        handleMessage() {},
    };
}

test('the mode climbs out of lava, and leaves a water bucket to self_preservation', async () => {
    const cells = pool();
    const climbs = [];
    const escape = createLavaEscape({ climb: async (_bot, exit) => { climbs.push(exit); return true; } });
    const agent = agentFor(botIn(cells));
    escape.round(agent);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(climbs.length, 1);
    assert.deepEqual([...agent.ran], ['mode:lava_safety']);
    assert.equal(agent.ran.why, 'I\'m in lava! Climbing out.', 'for the result of what it stops');

    const withBucket = agentFor(botIn(cells, { items: ['water_bucket'] }));
    escape.round(withBucket);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(climbs.length, 1, 'a water bucket is self_preservation\'s to use');

    const creative = agentFor(botIn(cells, { gameMode: 'creative' }));
    escape.round(creative);
    assert.equal(climbs.length, 1, 'lava does nothing in creative mode');
});

test('after a climb that failed, self_preservation gets its turn before the next', async () => {
    const cells = pool();
    let t = 0, climbs = 0;
    const escape = createLavaEscape({ now: () => t, climb: async () => { climbs++; return false; } });
    const agent = agentFor(botIn(cells));
    escape.round(agent);
    await new Promise(resolve => setTimeout(resolve, 10));
    t += 500;
    escape.round(agent);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(climbs, 1, 'not straight away');
    t += 2000;
    escape.round(agent);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(climbs, 2, 'then again');
});

test('the keys push toward the edge whichever way the bot faces: forward, back, or to a side', () => {
    const on = keys => Object.keys(keys).filter(key => keys[key]).sort();
    // Yaw 0 faces north (-z), as mineflayer counts it.
    assert.deepEqual(on(keysToward(0, 0, -1)), ['forward']);
    assert.deepEqual(on(keysToward(0, 0, 1)), ['back'], 'the edge behind it');
    assert.deepEqual(on(keysToward(0, 1, 0)), ['right'], 'east, to its right');
    assert.deepEqual(on(keysToward(0, -1, 0)), ['left']);
    assert.deepEqual(on(keysToward(0, 1, 1)), ['back', 'right'], 'behind and to the right');
    assert.deepEqual(on(keysToward(Math.PI / 2, -1, 0)), ['forward'], 'facing west');
});
