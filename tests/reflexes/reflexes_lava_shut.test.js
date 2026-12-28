// SPDX-License-Identifier: CC0-1.0
// Lava let in by a dig: which holes are shut, how the bot gets clear of one, and that whoever asked for the dig waits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import Vec3 from 'vec3';
import { bodyMeets, fillerOf, installLavaShut, lavaRunsInto, wayBack } from '../../src/agent/reflexes/lava_shut.js';
import { DIG, GOTO } from '../../src/agent/body/points.js';
import { ROUTE_DIG } from '../../src/agent/library/route_search.js';
import { WORLD_QUERIES } from '../../src/agent/library/world_queries.js';
import { answer } from '../helpers/slots.js';

const key = at => `${at.x},${at.y},${at.z}`;
const blockOf = (name, at) => ({ name, position: new Vec3(at.x, at.y, at.z), boundingBox: /air|lava/.test(name) ? 'empty' : 'block' });
// A tunnel along x at y 10, z 0, open from x -6 to 0, in solid rock.
function rock(cells = {}) {
    const names = { ...cells };
    for (let x = -6; x <= 0; x++) for (const y of [10, 11]) names[`${x},${y},0`] ??= 'air';
    return { names, at: pos => blockOf(names[key(pos)] ?? 'deepslate', pos) };
}

function setup(world, { items = [{ name: 'cobbled_deepslate' }], feet = new Vec3(0.5, 10, 0.5), on = () => true } = {}) {
    const placed = [], said = [], points = new Map();
    const bot = Object.assign(new EventEmitter(), {
        entity: { position: feet, yaw: 0, onGround: true }, game: { gameMode: 'survival', dimension: 'overworld' }, output: '',
        inventory: { items: () => items }, controls: {}, stops: 0,
        blockAt: pos => world.at(pos),
        equip: async () => {}, clearControlStates: () => {}, stopDigging() { this.stops++; this.emit('stop'); },
        // Holding a key takes the bot a tenth of a block that way: yaw 0 faces north, so left is west.
        setControlState(name, down) {
            this.controls[name] = down;
            const by = { left: [-1, 0], right: [1, 0], forward: [0, -1], back: [0, 1] }[name];
            if (down && by) this.entity.position = this.entity.position.offset(by[0] * 0.3, 0, by[1] * 0.3);
        },
        placeBlock: (against, face) => { const at = against.position.plus(face); placed.push(key(at)); world.names[key(at)] = 'cobbled_deepslate'; return Promise.resolve(); },
        pathfinder: { goal: null, goals: [], setGoal(goal) { this.goal = goal; this.goals.push(goal); } },
    });
    const agent = { bot, shut_up: true, openChat: text => said.push(text) };
    answer(bot, WORLD_QUERIES, { believedAt: (_bot, pos) => world.at(pos) });
    const ctx = { agent, intercept: (point, band, fn) => points.set(point, fn), listen: (from, event, fn) => from.on(event, fn) };
    const shut = installLavaShut(ctx, { on });
    const digs = [];
    const dig = at => points.get(DIG)(block => { digs.push(key(block.position)); world.names[key(block.position)] = 'air'; return Promise.resolve(); }, world.at(at));
    return { bot, world, placed, said, digs, dig, shut, points };
}

test('lava runs into a cell from beside it and from over it, not from under it', () => {
    const at = { x: 1, y: 10, z: 0 };
    for (const [cell, runs] of [['2,10,0', true], ['1,10,1', true], ['1,11,0', true], ['1,9,0', false], ['2,11,0', false]]) {
        assert.equal(lavaRunsInto(rock({ [cell]: 'lava' }).at, at), runs, cell);
    }
});

test('a hole is filled with common rock before planks, and with nothing else', () => {
    assert.equal(fillerOf([{ name: 'oak_planks' }, { name: 'diamond' }, { name: 'dirt' }]).name, 'dirt');
    assert.equal(fillerOf([{ name: 'oak_planks' }]).name, 'oak_planks');
    assert.equal(fillerOf([{ name: 'gravel' }, { name: 'diamond_block' }]), null);
});

test('the body is in the hole at its feet and head, and under one overhead', () => {
    const feet = { x: 0.5, y: 10, z: 0.5 };
    assert.equal(bodyMeets(feet, { x: 0, y: 11, z: 0 }), true);
    assert.equal(bodyMeets(feet, { x: 0, y: 12, z: 0 }), false);
    assert.equal(bodyMeets(feet, { x: 0, y: 12, z: 0 }, { under: true }), true);
    assert.equal(bodyMeets(feet, { x: 1, y: 10, z: 0 }), false);
    assert.equal(bodyMeets({ x: 0.8, y: 10, z: 0.5 }, { x: 1, y: 10, z: 0 }), true, 'partly in it');
});

test('the way back goes along the tunnel, away from the hole, and never through lava', () => {
    const feet = { x: 0.5, y: 10, z: 0.5 }, hole = { x: 1, y: 10, z: 0 };
    assert.deepEqual(wayBack(rock().at, feet, hole, 3).map(key), ['-1,10,0', '-2,10,0', '-3,10,0']);
    assert.deepEqual(wayBack(rock({ '-2,10,0': 'lava' }).at, feet, hole, 3).map(key), ['-1,10,0']);
    // A stair it came down by.
    const stair = rock({ '-1,10,0': 'deepslate', '-1,12,0': 'air', '0,12,0': 'air' });
    assert.equal(key(wayBack(stair.at, feet, hole, 1)[0]), '-1,11,0');
});

test('a dig that opens onto lava ends with the hole shut, and that block is not dug again', async () => {
    const { dig, placed, bot, digs, points } = setup(rock({ '2,10,0': 'lava' }));
    await dig({ x: 1, y: 10, z: 0 });
    assert.deepEqual(placed, ['1,10,0']);
    assert.match(bot.output, /lava behind the block at \(1, 10, 0\).*shut the hole again with cobbled_deepslate/);
    await assert.rejects(dig({ x: 1, y: 10, z: 0 }), /holds back lava/);
    assert.equal(digs.length, 1);
    assert.equal(points.get(ROUTE_DIG)(() => true, {}, { position: new Vec3(1, 10, 0) }), false);
    assert.equal(points.get(ROUTE_DIG)(() => true, {}, { position: new Vec3(1, 11, 0) }), true);
});

test('a dig with no lava by it, or with the lava reflex off, is left alone', async () => {
    const dry = setup(rock({ '1,9,0': 'lava' }));
    await dry.dig({ x: 1, y: 10, z: 0 });
    assert.deepEqual(dry.placed, []);
    const off = setup(rock({ '2,10,0': 'lava' }), { on: () => false });
    await off.dig({ x: 1, y: 10, z: 0 });
    assert.deepEqual(off.placed, []);
});

test('with nothing to shut it with the bot walks back along its tunnel and says so', async () => {
    const { dig, placed, bot } = setup(rock({ '2,10,0': 'lava' }), { items: [{ name: 'diamond' }] });
    await dig({ x: 1, y: 10, z: 0 });
    assert.deepEqual(placed, []);
    assert.ok(bot.entity.position.x < -3.5, `it backed off to ${bot.entity.position}`);
    assert.match(bot.output, /no block to shut it with.*backed away/);
    assert.ok(Object.values(bot.controls).every(down => !down), 'and let go of the keys');
});

test('lava that runs into a cell dug a moment ago breaks off the dig under way, which waits for the hole to be shut', async () => {
    const { bot, world, dig, placed, points } = setup(rock());
    await dig({ x: 1, y: 11, z: 0 });
    let ended = false;
    const second = points.get(DIG)(() => new Promise((_, reject) => bot.once('stop', () => reject(new Error('Digging aborted')))), world.at({ x: 1, y: 10, z: 0 }))
        .catch(error => { ended = true; assert.match(error.message, /aborted/); assert.deepEqual(placed, ['1,11,0'], 'shut before the dig ended'); });
    world.names['1,11,0'] = 'lava';
    bot.emit('blockUpdate', blockOf('air', { x: 1, y: 11, z: 0 }), world.at({ x: 1, y: 11, z: 0 }));
    await second;
    assert.ok(ended);
    assert.equal(bot.stops, 1);
});

test('lava in a cell the bot never dug is not its hole', () => {
    const { bot, world, shut } = setup(rock());
    world.names['-3,10,0'] = 'lava';
    bot.emit('blockUpdate', blockOf('air', { x: -3, y: 10, z: 0 }), world.at({ x: -3, y: 10, z: 0 }));
    assert.equal(shut.busy, false);
});

test('a walk is held while the hole is shut, and gone on with', async () => {
    const { bot, world, dig, placed, points } = setup(rock());
    await dig({ x: 1, y: 10, z: 0 });
    const goal = { x: 9 };
    let goes = 0;
    bot.pathfinder.goal = goal;
    const walk = points.get(GOTO)(async () => {
        if (++goes > 1) return 'there';
        await new Promise((_, reject) => { const set = bot.pathfinder.setGoal; bot.pathfinder.setGoal = function (to) { set.call(this, to); reject(new Error('GoalChanged')); }; });
    }, goal);
    world.names['1,10,0'] = 'lava';
    bot.emit('blockUpdate', blockOf('air', { x: 1, y: 10, z: 0 }), world.at({ x: 1, y: 10, z: 0 }));
    assert.equal(await walk, 'there');
    assert.deepEqual(placed, ['1,10,0']);
});

test('a walk sent by its goal alone is given its goal back', async () => {
    const { bot, world, dig, shut } = setup(rock());
    await dig({ x: 1, y: 10, z: 0 });
    const goal = { x: 9 };
    bot.pathfinder.goal = goal;
    world.names['1,10,0'] = 'lava';
    bot.emit('blockUpdate', blockOf('air', { x: 1, y: 10, z: 0 }), world.at({ x: 1, y: 10, z: 0 }));
    while (shut.busy) await new Promise(resolve => setTimeout(resolve, 5));
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.deepEqual(bot.pathfinder.goals, [null, goal]);
});

test('deep down it looks up into a cell it opened at head height, and shuts it on the lava it finds there', async () => {
    const run = async (deep, shows = -0.3) => {
        const y = deep ? -54 : 40, up = `1,${y + 2},0`, names = { [`0,${y},0`]: 'air', [`0,${y + 1},0`]: 'air', [up]: 'lava' };
        const seen = new Set(), looks = [];
        const world = { names, at: pos => (key(pos) === up && !seen.has(up) ? null : blockOf(names[key(pos)] ?? 'deepslate', pos)) };
        const scene = setup(world, { feet: new Vec3(0.5, y, 0.5) });
        // The block over the hole, 0.38 over its eyes and a block off, comes onto the screen some way under it.
        scene.bot.look = (_yaw, pitch) => { looks.push(pitch); if (pitch > shows) seen.add(up); return Promise.resolve(); };
        await scene.dig({ x: 1, y: y + 1, z: 0 });
        return { looks: looks.length, highest: Math.max(...looks), placed: scene.placed };
    };
    const near = await run(true);
    assert.deepEqual([near.looks, near.placed], [1, ['1,-53,0']]);
    assert.ok(near.highest < 0, `no farther up than it takes: ${near.highest}`);
    const narrow = await run(true, 0.3);
    assert.deepEqual([narrow.looks, narrow.placed], [3, ['1,-53,0']], 'and all the way where the screen shows less');
    const high = await run(false);
    assert.deepEqual([high.looks, high.placed], [0, []]);
});
