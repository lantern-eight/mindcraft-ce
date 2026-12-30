// A house whose floor lies on the ground has its door one block up: the bot clicks it open from below, jumps in and goes on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Vec3 } from 'vec3';
import pf from 'mineflayer-pathfinder';
import '../src/agent/library/route_search.js';
import { stepsUpToDoors } from '../src/agent/library/door_steps.js';
import { pathfinderBot } from './helpers/pathfinder_bot.js';

const require = createRequire(import.meta.url);

// Ground at y 69, and from x = 1 on a floor at y 70 with a wall at x = 1, and a door in it at z = 0.
function atTheHouse({ door = 'oak_door', roomToJump = true, stepHigh = 70 } = {}) {
    const blocks = (x, y, z) => (y <= 69 || (x >= 1 && y <= stepHigh) || (x === 1 && y <= 74 && !(z === 0 && y <= stepHigh + 2)) || (!roomToJump && x === 0 && y === 72) ? 'stone' : 'air');
    const bot = pathfinderBot({ blocks, position: new Vec3(-1.5, 70, 0.5) });
    const Block = require('prismarine-block')(bot.registry);
    const put = open => {
        for (const [y, half] of [[stepHigh + 1, 'lower'], [stepHigh + 2, 'upper']]) {
            const states = door.endsWith('_door') ? { facing: 'east', half, hinge: 'left', open, powered: false } : { facing: 'east', in_wall: false, open, powered: false };
            if (door.endsWith('_door') || half === 'lower') bot.world.setBlockStateId(new Vec3(1, y, 0), Block.fromProperties(door, states, 0).stateId);
        }
    };
    put(false);
    bot.clicks = 0;
    bot.activateBlock = block => { assert.equal(block.name, door); bot.clicks++; put(true); return Promise.resolve(); };
    return { bot, put };
}
const stepsAt = (bot, x, y, z) => stepsUpToDoors(new pf.Movements(bot), { x, y, z, remainingBlocks: 0 }).map(step => ({ to: `${step.x},${step.y},${step.z}`, clicks: step.toPlace.map(each => `${each.x},${each.y},${each.z}`), digs: step.toBreak.length }));

test('a shut door or gate one block up is a step with a click', t => {
    for (const door of ['oak_door', 'oak_fence_gate']) {
        const { bot } = atTheHouse({ door });
        t.after(() => bot.end());
        assert.deepEqual(stepsAt(bot, 0, 70, 0), [{ to: '1,71,0', clicks: ['1,71,0'], digs: 0 }], door);
        assert.deepEqual(stepsAt(bot, 0, 70, 1), [], 'the wall beside it is none');
    }
});

test('an open one is left to the library, an iron one is no way, and neither is one too high or under a low roof', t => {
    const { bot, put } = atTheHouse();
    put(true);
    const others = [atTheHouse({ door: 'iron_door' }), atTheHouse({ roomToJump: false }), atTheHouse({ stepHigh: 71 })];
    t.after(() => { bot.end(); others.forEach(other => other.bot.end()); });
    assert.deepEqual(stepsAt(bot, 0, 70, 0), []);
    for (const other of others) assert.deepEqual(stepsAt(other.bot, 0, 70, 0), []);
});

test('movements that open no doors get no such step', t => {
    const { bot } = atTheHouse();
    t.after(() => bot.end());
    const movements = Object.assign(new pf.Movements(bot), { canOpenDoors: false });
    assert.deepEqual(stepsUpToDoors(movements, { x: 0, y: 70, z: 0, remainingBlocks: 0 }), []);
});

test('the bot walks up to such a door, opens it once and goes in', async t => {
    const { bot } = atTheHouse();
    t.after(() => bot.end());
    bot.pathfinder.setMovements(Object.assign(new pf.Movements(bot), { canDig: false, scafoldingBlocks: [] }));
    const resets = [];
    bot.on('path_reset', reason => resets.push(reason));
    bot.pathfinder.setGoal(new pf.goals.GoalBlock(4, 71, 0));
    for (let tick = 0; tick < 200 && bot.pathfinder.goal; tick++) await bot.tick();
    assert.equal(bot.clicks, 1);
    assert.ok(bot.entity.position.distanceTo(new Vec3(4.5, 71, 0.5)) < 0.8, `the bot is at ${bot.entity.position}, resets: ${resets}`);
});
