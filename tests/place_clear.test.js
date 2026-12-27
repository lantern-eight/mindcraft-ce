// SPDX-License-Identifier: CC0-1.0
// Placing a block under itself in mid-jump: the placing waits until the bot's feet are clear of the cell, through
// a landing and the next jump, since a server won't put a block inside a player. Most of these use Bedrock's
// placing, whose click goes out about three game ticks after it is asked for; the Java ones use mineflayer's, whose
// click follows its look.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { placeClear, placeClearWith, bodyInCell, faceAtCrosshair, keyToward, reachesIn } from '../src/agent/library/place_clear.js';

// A bot that jumps from y 1 (feet), tick by tick, rising a block and a quarter and coming down again, over and over.
// Its placing is mineflayer's on Bedrock: it looks at the point it clicks and waits 120 ms, about three game ticks,
// before the click goes out. `sent` has the height of the feet as each click goes.
function jumpingBot(lagTicks = 3) {
    const bot = new EventEmitter();
    bot.entity = { position: new Vec3(0.5, 1, 0.5), velocity: new Vec3(0, 0, 0), onGround: false };
    const sent = [];
    bot.placeBlock = async (ref, face) => {
        for (let k = 0; k < lagTicks; k++) await new Promise(resolve => bot.once('physicsTick', resolve));
        sent.push(bot.entity.position.y);
        return ref.position.plus(face);
    };
    const heights = [1.42, 1.75, 1.99, 2.17, 2.25, 2.2, 1.9, 1.5, 1.0];
    let i = 0;
    const timer = setInterval(() => {
        // As after a game tick, the velocity is the rise the next tick will add.
        const y = heights[i % heights.length], next = heights[(i + 1) % heights.length];
        bot.entity.position = new Vec3(0.5, y, 0.5);
        bot.entity.velocity = new Vec3(0, next - y, 0);
        bot.entity.onGround = y === 1;
        i++;
        bot.emit('physicsTick');
    }, 5);
    return { bot, sent, stop: () => clearInterval(timer) };
}

// A bot on Java, as mineflayer and fair play make it. Its placing turns to the middle of the face it clicks first,
// unless told not to look, and the click goes out the moment the turn is done; the turn goes at a player's speed
// and takes `turnTicks` game ticks. A bot that falls behind runs the game ticks it missed one after another, with
// nothing else in between, `batch` at a time, so a wait for a tick ends only after the last of them. Looking
// straight down, it has the top of the block under its feet under its crosshair.
function laggingJavaBot({ batch = 4, turnTicks = 6 } = {}) {
    const bot = new EventEmitter();
    bot.entity = { position: new Vec3(0.5, 1, 0.5), velocity: new Vec3(0, 0, 0), onGround: true, yaw: 1, pitch: 0 };
    const sent = [];
    const tick = () => new Promise(resolve => bot.once('physicsTick', resolve));
    bot.look = async (yaw, pitch) => { bot.entity.yaw = yaw; bot.entity.pitch = pitch; };
    bot.lookAt = async () => { for (let k = 0; k < turnTicks; k++) await tick(); };
    bot.blockAtCursor = () => bot.entity.pitch < -1.5 ? { position: new Vec3(0, 0, 0), intersect: new Vec3(0.5, 1, 0.5) } : null;
    bot._placeBlockWithOptions = async (ref, face, options) => {
        if (options.forceLook !== 'ignore') await bot.lookAt(ref.position.offset(0.5, 1, 0.5));
        sent.push(bot.entity.position.y);
        return ref.position.plus(face);
    };
    bot.placeBlock = (ref, face) => bot._placeBlockWithOptions(ref, face, { swingArm: 'right' });
    const heights = [1.42, 1.75, 1.99, 2.17, 2.25, 2.2, 1.9, 1.5, 1.0];
    let i = 0;
    const timer = setInterval(() => {
        for (let k = 0; k < batch; k++) {
            const y = heights[i % heights.length], next = heights[(i + 1) % heights.length];
            bot.entity.position = new Vec3(0.5, y, 0.5);
            bot.entity.velocity = new Vec3(0, next - y, 0);
            bot.entity.onGround = y === 1;
            i++;
            bot.emit('physicsTick');
        }
    }, 5);
    return { bot, sent, stop: () => clearInterval(timer) };
}

test('a block placed into the cell the bot is jumping out of waits until its feet are clear of it', async () => {
    const { bot, sent, stop } = jumpingBot();
    placeClearWith({ clickLagTicks: 3 })(bot);
    bot.entity.position = new Vec3(0.5, 1.2, 0.5);
    await bot.placeBlock({ position: new Vec3(0, 0, 0) }, new Vec3(0, 1, 0)); // into the cell at y 1
    stop();
    assert.ok(sent[0] >= 2.08, `clicked with the feet at ${sent[0]}, clear of the cell's top at 2`);
});

test('the click, sent after the look and the pause before it, finds the feet clear of the cell', async () => {
    // Let go only once the feet were clear, the click went out three ticks later, as the bot came down again.
    const { bot, sent, stop } = jumpingBot();
    let looked = null;
    bot.lookAt = async point => { looked = point; };
    placeClearWith({ clickLagTicks: 3 })(bot);
    bot.entity.position = new Vec3(0.5, 1, 0.5);
    bot.entity.onGround = true;
    await bot.placeBlock({ position: new Vec3(0, 0, 0) }, new Vec3(0, 1, 0));
    stop();
    assert.ok(sent[0] >= 2.08, `clicked with the feet at ${sent[0]}, clear of the cell's top at 2`);
    assert.deepEqual(looked && [looked.x, looked.y, looked.z], [0.5, 1, 0.5], 'it looked at the face it clicks while it waited');
});

test('a pillar\'s block asked for once the bot has landed again waits for the next jump', async () => {
    const { bot, sent, stop } = jumpingBot();
    placeClearWith({ clickLagTicks: 3 })(bot);
    bot.entity.position = new Vec3(0.5, 1, 0.5);
    bot.entity.onGround = true;
    await bot.placeBlock({ position: new Vec3(0, 0, 0) }, new Vec3(0, 1, 0)); // on top of the block under its feet
    stop();
    assert.ok(sent[0] >= 2.08, `clicked with the feet at ${sent[0]}, clear of the cell's top at 2`);
});

test('a block placed anywhere else, or beside the bot while it stands, goes at once', async () => {
    const bot = new EventEmitter();
    bot.entity = { position: new Vec3(0.5, 1.2, 0.5), velocity: new Vec3(0, 0.3, 0), onGround: false };
    let calls = 0;
    bot.placeBlock = async () => { calls++; };
    placeClearWith({ clickLagTicks: 3 })(bot);
    await bot.placeBlock({ position: new Vec3(3, 0, 0) }, new Vec3(0, 1, 0)); // a cell beside the bot
    bot.entity.onGround = true;
    await bot.placeBlock({ position: new Vec3(-1, 1, 0) }, new Vec3(1, 0, 0)); // standing, against the side of a block
    assert.equal(calls, 2);
    assert.ok(bodyInCell(new Vec3(0.5, 1.2, 0.5), new Vec3(0, 1, 0)));
    assert.ok(!bodyInCell(new Vec3(0.5, 2.1, 0.5), new Vec3(0, 1, 0)));
    assert.ok(!bodyInCell(new Vec3(1.9, 1, 0.5), new Vec3(0, 1, 0)));
});

// A bot in water with its head in the cell over it: it rises with jump held, sinks with sneak, and does so a little each tick.
function swimmingBot({ y = 0.6, floor = 0, rises = false } = {}) {
    const bot = new EventEmitter(), keys = { jump: true, sneak: false }, sent = [];
    bot.entity = { position: new Vec3(0.5, y, 0.5), velocity: new Vec3(0, 0, 0), onGround: false, isInWater: true };
    bot.setControlState = (key, on) => { keys[key] = on; };
    bot.placeBlock = async () => { sent.push([bot.entity.position.y, keys.sneak]); };
    const timer = setInterval(() => {
        const up = rises || keys.jump, p = bot.entity.position;
        bot.entity.position = new Vec3(p.x, Math.max(floor, p.y + (up ? 0.1 : keys.sneak ? -0.1 : -0.02)), p.z);
        bot.emit('physicsTick');
    }, 2);
    return { bot, keys, sent, stop: () => clearInterval(timer) };
}

test('a swimming bot shuts a hole over its head from below, and doesn\'t rise through it first', async () => {
    const { bot, keys, sent, stop } = swimmingBot();
    placeClearWith({ clickLagTicks: 3 })(bot);
    await bot.placeBlock({ position: new Vec3(1, 2, 0) }, new Vec3(-1, 0, 0)); // the hole at y 2, against its side
    stop();
    assert.ok(sent[0][0] + 1.8 <= 2, `clicked with the head at ${sent[0][0] + 1.8}, under the hole`);
    assert.equal(sent[0][1], true, 'held down as it clicks');
    assert.equal(keys.sneak, false, 'and let go after');
});

test('carried up into the hole all the same, it keeps the block', async () => {
    const { bot, keys, sent, stop } = swimmingBot({ rises: true });
    placeClearWith({ clickLagTicks: 3 })(bot);
    await assert.rejects(bot.placeBlock({ position: new Vec3(1, 2, 0) }, new Vec3(-1, 0, 0)), /in the hole/);
    stop();
    assert.deepEqual(sent, []);
    assert.equal(keys.sneak, false);
});

test('on Java, whose click follows the look, the click finds the feet clear of the cell too', async () => {
    // A bot building up a cliff on Java was refused three hundred times in one spot: each refusal planned again at
    // once, and asked for the same block in the same jump, the feet still in the cell.
    const { bot, sent, stop } = laggingJavaBot({ batch: 1 });
    placeClear(bot);
    bot.entity.position = new Vec3(0.5, 1, 0.5);
    bot.entity.onGround = true;
    await bot.placeBlock({ position: new Vec3(0, 0, 0) }, new Vec3(0, 1, 0));
    stop();
    assert.ok(sent[0] >= 2.08, `clicked with the feet at ${sent[0]}, clear of the cell's top at 2`);
});

test('on Java, a pillar\'s block is clicked at the crosshair, with no slow turn first, even by a bot catching up', async () => {
    // Building a pillar on Java, a bot let its placing go at the top of its jump; mineflayer's placing then turned
    // to the very middle of the face below, round the other way in yaw, at a player's speed, and the click went
    // out most of a second later with the feet back down in the cell. A bot behind by a few ticks (a route search
    // running) missed the top of the jump the same way. The server refused both.
    for (let start = 0; start < 9; start++) {
        const { bot, sent, stop } = laggingJavaBot();
        placeClear(bot);
        for (let k = 0; k < start; k++) await new Promise(resolve => bot.once('physicsTick', resolve));
        bot.entity.onGround = true;
        bot.entity.position = new Vec3(0.5, 1, 0.5);
        await bot.placeBlock({ position: new Vec3(0, 0, 0) }, new Vec3(0, 1, 0));
        stop();
        assert.ok(sent[0] >= 2.08, `starting ${start} ticks in, clicked with the feet at ${sent[0]}, clear of the cell's top at 2`);
    }
});

test('on Java, a pillar\'s block asked for while the bot drops onto the cell waits for it to land and jump clear', async () => {
    // A step down landed the bot where the next block of its pillar went. Asked for as it fell, over the cell,
    // the placing went at once, turned to the face as the bot fell, and clicked with the bot landed in the cell.
    for (let start = 0; start < 9; start++) {
        const { bot, sent, stop } = laggingJavaBot({ batch: 1 });
        placeClear(bot);
        for (let k = 0; k < start; k++) await new Promise(resolve => bot.once('physicsTick', resolve));
        bot.entity.onGround = false;
        bot.entity.position = new Vec3(0.5, 2.2, 0.5);
        bot.entity.velocity = new Vec3(0, -0.3, 0);
        await bot.placeBlock({ position: new Vec3(0, 0, 0) }, new Vec3(0, 1, 0));
        stop();
        assert.ok(sent[0] >= 2.08, `starting ${start} ticks in, clicked with the feet at ${sent[0]}, clear of the cell's top at 2`);
    }
});

test('the face under the crosshair is the one meant only if the crosshair is on that very face', () => {
    const bot = { blockAtCursor: () => hit };
    let hit = { position: new Vec3(3, 4, 5), intersect: new Vec3(3.4, 5, 5.7) };
    const point = faceAtCrosshair(bot, { position: new Vec3(3, 4, 5) }, new Vec3(0, 1, 0));
    assert.ok(point && Math.abs(point.x - 0.4) < 1e-9 && point.y === 1 && Math.abs(point.z - 0.7) < 1e-9, `the point on the top: ${point}`);
    assert.equal(faceAtCrosshair(bot, { position: new Vec3(3, 4, 5) }, new Vec3(1, 0, 0)), null, 'the top, not the side');
    assert.equal(faceAtCrosshair(bot, { position: new Vec3(3, 3, 5) }, new Vec3(0, 1, 0)), null, 'another block');
    hit = null;
    assert.equal(faceAtCrosshair(bot, { position: new Vec3(3, 4, 5) }, new Vec3(0, 1, 0)), null, 'nothing in reach');
});

// A bot standing at feet height 1, facing north (yaw 0: forward is -z, left is -x). Each game tick a key held
// walks it a twentieth of a block that way, and `push` carries it east, as a stream would. `sent` has where the
// feet were as each click went, and `keys` every key pressed or let go.
function standingBot(x, { push = 0 } = {}) {
    const bot = new EventEmitter();
    bot.entity = { position: new Vec3(x, 1, 0.5), velocity: new Vec3(0, 0, 0), onGround: true, yaw: 0, pitch: 0 };
    const sent = [], keys = [], down = new Set();
    bot.setControlState = (key, on) => { keys.push([key, on]); if (on) down.add(key); else down.delete(key); };
    bot.placeBlock = async (ref, face) => { sent.push(bot.entity.position.x); return ref.position.plus(face); };
    const ways = { forward: [0, -1], back: [0, 1], left: [-1, 0], right: [1, 0] };
    const timer = setInterval(() => {
        const p = bot.entity.position;
        let dx = push, dz = 0;
        for (const key of down) { dx += ways[key][0] * 0.05; dz += ways[key][1] * 0.05; }
        bot.entity.position = new Vec3(p.x + dx, p.y, p.z + dz);
        bot.emit('physicsTick');
    }, 5);
    return { bot, sent, keys, down, stop: () => clearInterval(timer) };
}

test('a block for the cell beside a standing bot whose side is in it waits for the bot to step back out', async () => {
    // Off the middle of its cell, the bot's side is 0.08 into the cell to the east, where a block is to go on top
    // of the one under that cell, for a step up. A server refuses it, and a route asked for it again and again.
    const { bot, sent, keys, down, stop } = standingBot(0.78);
    placeClearWith({ clickLagTicks: 3 })(bot);
    await bot.placeBlock({ position: new Vec3(1, 0, 0) }, new Vec3(0, 1, 0)); // into the cell at x 1, y 1
    stop();
    assert.equal(sent.length, 1, 'one click went out');
    assert.ok(sent[0] + 0.3 < 1, `clicked from x ${sent[0]}, with its side clear of the cell`);
    assert.deepEqual(keys[0], ['left', true], 'facing north, it sidesteps west, toward the middle of its own cell');
    assert.equal(down.size, 0, 'and lets the key go');
    assert.ok(reachesIn(new Vec3(0.78, 1, 0.5), new Vec3(1, 1, 0)) && !reachesIn(new Vec3(0.6, 1, 0.5), new Vec3(1, 1, 0)));
    assert.ok(!reachesIn(new Vec3(1.2, 1, 0.5), new Vec3(1, 1, 0)), 'in the cell\'s own column is the jump\'s business');
    assert.equal(keyToward(Math.PI / 2, -1, 0), 'forward', 'facing west, west is forward');
    assert.equal(keyToward(Math.PI, -1, 0), 'right', 'facing south, west is to the right');
});

test('a standing bot a stream holds in the cell beside is not waited for long: the placing goes ahead', async () => {
    const { bot, sent, down, stop } = standingBot(0.78, { push: 0.05 });
    placeClearWith({ clickLagTicks: 3 })(bot);
    const started = Date.now();
    await bot.placeBlock({ position: new Vec3(1, 0, 0) }, new Vec3(0, 1, 0));
    stop();
    assert.equal(sent.length, 1, 'the click went out, for the server to answer');
    assert.ok(Date.now() - started < 4000);
    assert.equal(down.size, 0, 'no key is left held');
});

test('a placing whose hand changed while it waited is given up, not clicked with what is in hand now', async () => {
    // Waiting for its jump, a placing was overtaken by the walk: the route was planned again, the next one dug the
    // block overhead first, and the click went out with the pickaxe in hand, which the server refused.
    const { bot, sent, stop } = jumpingBot();
    bot.heldItem = { type: 1, name: 'dirt' };
    placeClearWith({ clickLagTicks: 3 })(bot);
    bot.entity.position = new Vec3(0.5, 1, 0.5);
    bot.entity.onGround = true;
    bot.once('physicsTick', () => { bot.heldItem = { type: 2, name: 'stone_pickaxe' }; });
    await assert.rejects(bot.placeBlock({ position: new Vec3(0, 0, 0) }, new Vec3(0, 1, 0)), /no longer in hand/);
    stop();
    assert.equal(sent.length, 0, 'no click went out');
});
