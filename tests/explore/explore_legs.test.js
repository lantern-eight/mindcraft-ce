// SPDX-License-Identifier: CC0-1.0
// The real legs' watch over a walk, on a pretend bot and pathfinder: swimming is limited without a break,
// however many legs it is spread over, and a leg that stops for water goes back to the last dry ground.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { realLegs, targetsOf } from '../../src/agent/explore/legs.js';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

/** A bot whose pathfinder walks for `ms` and then arrives, unless its goal is taken away first. */
function pretendBot() {
    const goals = [];
    let stop = null;
    const bot = {
        interrupt_code: false,
        entity: { position: new Vec3(0.5, 64, 0.5), onGround: true, isInWater: false },
        blockAt: () => ({ name: 'air' }),
        findBlocks: () => [],
        pathfinder: {
            walkMs: 1000,
            onWalk: () => {},
            setMovements() {},
            goto(goal) {
                goals.push(goal);
                bot.pathfinder.onWalk(goals.length);
                return new Promise((resolve, reject) => {
                    const timer = setTimeout(resolve, bot.pathfinder.walkMs);
                    stop = () => { clearTimeout(timer); reject(Object.assign(new Error('Goal changed'), { name: 'GoalChanged' })); };
                });
            },
            setGoal(goal) { if (goal === null) stop?.(); },
        },
    };
    return { bot, goals };
}
const quick = { swimMs: 150, stallMs: 5000, watchMs: 10, shoreMs: 500, movements: () => ({}) };

test('a leg\'s limits end with it, arrived or not: what is collected next may be dug for', async () => {
    for (const ends of ['arrived', 'no_path']) {
        const { bot } = pretendBot();
        const before = {}, leg = {}, walkedWith = [];
        Object.assign(bot.pathfinder, { walkMs: 1, movements: before, setMovements(movements) { this.movements = movements; } });
        bot.pathfinder.onWalk = () => {
            walkedWith.push(bot.pathfinder.movements);
            if (ends === 'no_path') throw Object.assign(new Error('No path to the goal!'), { name: 'NoPath' });
        };
        assert.equal(await realLegs(bot, { ...quick, movements: () => leg }).walk({ x: 32, y: 64, z: 0 }), ends);
        assert.ok(walkedWith.length > 0 && walkedWith.every(movements => movements === leg));
        assert.ok(bot.pathfinder.movements === before, 'put back');
    }
});

test('swimming is limited without a break, across legs, and the bot goes back to the last dry ground', async () => {
    const { bot, goals } = pretendBot();
    const legs = realLegs(bot, quick);
    // The first leg starts on the shore, wades in after 40 ms and arrives in the water at 120 ms: under the limit.
    bot.pathfinder.walkMs = 120;
    setTimeout(() => { bot.entity.position = new Vec3(10.5, 63, 0.5); bot.entity.onGround = false; bot.entity.isInWater = true; }, 40);
    assert.equal(await legs.walk({ x: 32, y: 64, z: 0 }), 'arrived');

    // The second starts in the water. The 80 ms already swum count, so it stops well before 150 ms of its own.
    bot.pathfinder.walkMs = 1000;
    const started = Date.now();
    bot.pathfinder.onWalk = n => { if (n === 3) { bot.pathfinder.walkMs = 5; bot.entity.position = new Vec3(0.5, 64, 0.5); bot.entity.isInWater = false; bot.entity.onGround = true; } };
    assert.equal(await legs.walk({ x: 64, y: 64, z: 0 }), 'water');
    assert.ok(Date.now() - started < 140, `stopped after ${Date.now() - started} ms`);
    // And it swam back to where it last stood dry: the shore it set out from.
    const back = goals.at(-1);
    assert.deepEqual([back.x, back.y, back.z], [0, 64, 0]);
});

test('a leg that stops moving ends as stalled', async () => {
    const { bot } = pretendBot();
    const legs = realLegs(bot, { ...quick, stallMs: 60 });
    assert.equal(await legs.walk({ x: 32, y: 64, z: 0 }), 'stalled');
});

test('a walk that ends in the water ends on the shore instead', async () => {
    const { bot, goals } = pretendBot();
    const legs = realLegs(bot, quick);
    bot.pathfinder.walkMs = 50;
    await legs.walk({ x: 32, y: 64, z: 0 }); // on dry ground: remembered
    bot.entity.position = new Vec3(8.5, 63, 0.5); bot.entity.isInWater = true; bot.entity.onGround = false;
    await legs.settle();
    const back = goals.at(-1);
    assert.deepEqual([back.x, back.y, back.z], [0, 64, 0]);
    await delay(20);
});

test('what to look for is split into the blocks and mobs the game knows', () => {
    const registry = { blocksByName: { sand: {}, red_sand: {} }, entitiesByName: { cow: {} } };
    assert.deepEqual(targetsOf(registry, ' Sand, minecraft:red_sand ,cow, beach'),
        { blocks: ['sand', 'red_sand'], mobs: ['cow'], unknown: ['beach'], all: ['sand', 'red_sand', 'cow'] });
});

test('with no way back to where it stood dry, the bot climbs out at the nearest bank it knows of', async () => {
    const { bot, goals } = pretendBot();
    const bank = new Vec3(6, 63, 3);
    bot.blockAt = pos => (pos.floored().equals(bank) ? { name: 'grass_block', boundingBox: 'block', position: bank } : { name: 'air', boundingBox: 'empty', position: pos.floored() });
    bot.findBlocks = () => [bank];
    const legs = realLegs(bot, quick);
    bot.pathfinder.walkMs = 20;
    await legs.walk({ x: 32, y: 64, z: 0 });                  // stood dry at the start: remembered
    bot.entity.position = new Vec3(8.5, 63, 0.5); bot.entity.isInWater = true; bot.entity.onGround = false;
    const goto = bot.pathfinder.goto;
    bot.pathfinder.goto = goal => {                             // no way back there
        if (goal.x === 0) { goals.push(goal); return Promise.reject(Object.assign(new Error('No path'), { name: 'NoPath' })); }
        return goto(goal);
    };
    await legs.settle();
    const climbed = goals.at(-1);
    assert.deepEqual([climbed.x, climbed.y, climbed.z], [6, 64, 3], 'to stand on the bank');
});

/**
 * A pretend world memory handle: `at(x, y, z)` names a remembered cell, or null for one never seen. `seeing`
 * says whether memory has taken in the view (`viewTakenIn`), and may change as the test runs.
 */
function pretendMemory(at, seeing = { viewTakenIn: true }) {
    return {
        blockAt: (x, y, z) => at(x, y, z), seenOpen: () => false, lookedAt: () => 0, nearestBlocks: () => [],
        get viewTakenIn() { return seeing.viewTakenIn; },
    };
}

test('a leg ending on remembered water, lava or a drop is known before setting out', () => {
    const { bot } = pretendBot();
    // East of x 20 a lake at 63; north of z -20 lava; west of x -20 the ground is 20 blocks down, over open air.
    const memory = pretendMemory((x, y, z) => {
        if (x >= 20) return y === 63 ? 'water' : y > 63 ? 'air' : null;
        if (z <= -20) return y === 63 ? 'lava' : y > 63 ? 'air' : null;
        if (x <= -20) return y === 43 ? 'stone' : y > 43 ? 'air' : null;
        return y === 63 ? 'grass_block' : y > 63 ? 'air' : null;
    });
    const legs = realLegs(bot, { ...quick, memory });
    assert.equal(legs.knownHazard({ x: 32, y: 64, z: 0 }), 'water');
    assert.equal(legs.knownHazard({ x: 0, y: 64, z: -32 }), 'lava');
    assert.equal(legs.knownHazard({ x: -32, y: 64, z: 0 }), 'drop');
    assert.equal(legs.knownHazard({ x: 0, y: 64, z: 10 }), null, 'plain ground');
});

test('ground never seen is no reason to turn, and neither is a puddle', () => {
    const { bot } = pretendBot();
    const legs = realLegs(bot, { ...quick, memory: pretendMemory((x, y, z) => (x === 32 && z === 0 && y === 63 ? 'water' : x > 100 ? null : y === 63 ? 'grass_block' : y > 63 ? 'air' : null)) });
    assert.equal(legs.knownHazard({ x: 32, y: 64, z: 0 }), null, 'one wet cell');
    assert.equal(legs.knownHazard({ x: 200, y: 64, z: 0 }), null, 'never seen');
    assert.equal(realLegs(bot, quick).knownHazard({ x: 32, y: 64, z: 0 }), null, 'no memory: nothing known');
});

test('underground, a leg ends at the farthest spot that way the bot has seen room to stand on', async () => {
    const { bot, goals } = pretendBot();
    // A stone roof 4 above the head; a tunnel east at y 64, seen as far as x 20, and rock never seen beyond.
    bot.blockAt = pos => (pos.y >= 68 ? { name: 'stone', boundingBox: 'block', position: pos } : { name: 'air', boundingBox: 'empty', position: pos });
    const tunnel = (x, y, z) => (x >= 0 && x <= 20 && z === 0 ? (y === 63 ? 'stone' : y === 64 || y === 65 ? 'air' : null) : null);
    const legs = realLegs(bot, { ...quick, memory: pretendMemory(tunnel) });
    bot.pathfinder.walkMs = 5;
    assert.equal(await legs.walk({ x: 32.5, y: 64, z: 0.5 }), 'arrived');
    const goal = goals.at(-1);
    assert.deepEqual([goal.x, goal.y, goal.z], [20, 64, 0], 'the end of what was seen of the tunnel');
});

test('underground, a side passage seen only a few blocks in round a corner is still a way on', async () => {
    const { bot, goals } = pretendBot();
    // A stone roof over the head, at the end of a passage; round the corner to the north, the mouth of a passage
    // east is seen, three blocks along and four to the side, and nothing past it. The leg's end is exactly 32
    // blocks off, so stepping two at a time from there tried 32, 30, ... 4 and never 3: the mouth was missed, and
    // the way was taken for blocked.
    bot.blockAt = pos => (pos.y >= 68 ? { name: 'stone', boundingBox: 'block', position: pos } : { name: 'air', boundingBox: 'empty', position: pos });
    const mouth = (x, y, z) => (x >= 2 && x <= 3 && z === -4 ? (y === 63 ? 'stone' : y === 64 || y === 65 ? 'air' : null) : null);
    const legs = realLegs(bot, { ...quick, memory: pretendMemory(mouth) });
    bot.pathfinder.walkMs = 5;
    assert.equal(await legs.walk({ x: 32.5, y: 64, z: 0.5 }), 'arrived');
    assert.deepEqual([goals.at(-1).x, goals.at(-1).y, goals.at(-1).z], [3, 64, -4], 'the mouth of the passage');
});

test('underground with no room seen that way, the way counts as blocked without a walk', async () => {
    const { bot, goals } = pretendBot();
    bot.blockAt = pos => (pos.y >= 68 ? { name: 'stone', boundingBox: 'block', position: pos } : { name: 'air', boundingBox: 'empty', position: pos });
    const legs = realLegs(bot, { ...quick, memory: pretendMemory(() => null) });
    assert.equal(await legs.walk({ x: -32, y: 64, z: 0 }), 'unseen');
    assert.equal(goals.length, 0);
});

test('underground with nothing seen that way, the bot faces that way and waits for memory before giving it up', async () => {
    const { bot, goals } = pretendBot();
    bot.blockAt = pos => (pos.y >= 68 ? { name: 'stone', boundingBox: 'block', position: pos } : { name: 'air', boundingBox: 'empty', position: pos });
    // The bot faces north; the tunnel runs east. Memory has taken in the view north, and takes in the tunnel only
    // once the bot faces east and a look that way is done.
    const looks = [];
    let facingEast = false, seenEast = false;
    bot.lookAt = async point => { looks.push(point); facingEast = point.x > bot.entity.position.x; };
    const seeing = { get viewTakenIn() { if (facingEast && !seenEast) { seenEast = true; return false; } return true; } };
    const tunnel = (x, y, z) => (seenEast && x >= 0 && x <= 20 && z === 0 ? (y === 63 ? 'stone' : y === 64 || y === 65 ? 'air' : null) : null);
    const legs = realLegs(bot, { ...quick, memory: pretendMemory(tunnel, seeing), takeInMs: 1000 });
    bot.pathfinder.walkMs = 5;
    assert.equal(await legs.walk({ x: 32.5, y: 64, z: 0.5 }), 'arrived');
    assert.equal(looks.length, 1, 'it turned to look that way');
    assert.deepEqual([goals.at(-1).x, goals.at(-1).z], [20, 0], 'and went as far as it then saw');
    // Rock seen right in front that way: it has looked, and gives the way up without turning.
    const walled = realLegs(bot, { ...quick, memory: pretendMemory((x, y, z) => (x === -1 && y === 64 ? 'stone' : null)) });
    assert.equal(await walled.walk({ x: -32, y: 64, z: 0.5 }), 'unseen');
    assert.equal(looks.length, 1, 'no turn to look at a wall already seen');
    // Facing that way and still seeing no room, the way is given up without a walk.
    const blank = realLegs(bot, { ...quick, memory: pretendMemory(() => null) });
    const walked = goals.length;
    assert.equal(await blank.walk({ x: -32, y: 64, z: 0.5 }), 'unseen');
    assert.equal(goals.length, walked);
});

test('under the open sky, or under leaves, a leg is a plain walk to its x and z', async () => {
    const { bot, goals } = pretendBot();
    bot.blockAt = pos => (pos.y >= 70 && pos.y <= 72 ? { name: 'oak_leaves', boundingBox: 'block', position: pos } : { name: 'air', boundingBox: 'empty', position: pos });
    const legs = realLegs(bot, { ...quick, memory: pretendMemory(() => null) });
    bot.pathfinder.walkMs = 5;
    assert.equal(await legs.walk({ x: 32, y: 64, z: 0 }), 'arrived');
    assert.equal(goals.at(-1).constructor.name, 'GoalNearXZ');
});

test('the kinds of ground worth naming are the ones in view, each once', () => {
    const { bot } = pretendBot();
    const blocks = [['sand', 3], ['sand', 4], ['stone', 5], ['birch_log', 6], ['iron_ore', 7], ['grass_block', 8]];
    bot.findBlocks = ({ matching }) => blocks.map(([, x]) => new Vec3(x, 63, 0)).filter(pos => matching(bot.blockAt(pos)));
    bot.blockAt = pos => ({ name: blocks.find(([, x]) => x === pos.x)?.[0] ?? 'air', boundingBox: 'block', position: pos });
    assert.deepEqual(realLegs(bot, quick).kinds().sort(), ['birch_log', 'iron_ore', 'sand']);
});

test('underground, a leg waits for memory to take in what is in view from here before choosing where to go', async () => {
    const { bot, goals } = pretendBot();
    bot.blockAt = pos => (pos.y >= 68 ? { name: 'stone', boundingBox: 'block', position: pos } : { name: 'air', boundingBox: 'empty', position: pos });
    // The tunnel on is only in memory once the look from here, which is still going on, is done.
    let seen = false;
    const seeing = { viewTakenIn: false };
    setTimeout(() => { seen = true; seeing.viewTakenIn = true; }, 120);
    const tunnel = (x, y, z) => (seen && x >= 0 && x <= 20 && z === 0 ? (y === 63 ? 'stone' : y === 64 || y === 65 ? 'air' : null) : null);
    const legs = realLegs(bot, { ...quick, memory: pretendMemory(tunnel, seeing), takeInMs: 1000 });
    bot.pathfinder.walkMs = 5;
    assert.equal(await legs.walk({ x: 32.5, y: 64, z: 0.5 }), 'arrived');
    assert.deepEqual([goals.at(-1).x, goals.at(-1).z], [20, 0]);
});
