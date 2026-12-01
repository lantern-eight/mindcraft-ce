// SPDX-License-Identifier: CC0-1.0
// Placing a block under itself in mid-jump, on Bedrock: the placing waits until the bot's feet are clear of the
// cell, through a landing and the next jump, since a Bedrock server won't put a block inside a player.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { placeClear, bodyInCell } from '../src/agent/bedrock/place_clear.js';

// A bot that jumps from y 1 (feet), tick by tick, rising a block and a quarter and coming down again, over and over.
function jumpingBot() {
    const bot = new EventEmitter();
    bot.entity = { position: new Vec3(0.5, 1, 0.5), velocity: new Vec3(0, 0, 0), onGround: false };
    const sent = [];
    bot.placeBlock = async (ref, face) => { sent.push(bot.entity.position.y); return ref.position.plus(face); };
    const heights = [1.42, 1.75, 1.99, 2.17, 2.25, 2.2, 1.9, 1.5, 1.0];
    let i = 0;
    const timer = setInterval(() => {
        const y = heights[i % heights.length], before = bot.entity.position.y;
        bot.entity.position = new Vec3(0.5, y, 0.5);
        bot.entity.velocity = new Vec3(0, y - before, 0);
        bot.entity.onGround = y === 1;
        i++;
        bot.emit('physicsTick');
    }, 5);
    return { bot, sent, stop: () => clearInterval(timer) };
}

test('a block placed into the cell the bot is jumping out of waits until its feet are clear of it', async () => {
    const { bot, sent, stop } = jumpingBot();
    placeClear(bot);
    bot.entity.position = new Vec3(0.5, 1.2, 0.5);
    await bot.placeBlock({ position: new Vec3(0, 0, 0) }, new Vec3(0, 1, 0)); // into the cell at y 1
    stop();
    assert.ok(sent[0] >= 2.08, `placed with the feet at ${sent[0]}, clear of the cell's top at 2`);
});

test('a pillar\'s block asked for once the bot has landed again waits for the next jump', async () => {
    const { bot, sent, stop } = jumpingBot();
    placeClear(bot);
    bot.entity.position = new Vec3(0.5, 1, 0.5);
    bot.entity.onGround = true;
    await bot.placeBlock({ position: new Vec3(0, 0, 0) }, new Vec3(0, 1, 0)); // on top of the block under its feet
    stop();
    assert.ok(sent[0] >= 2.08, `placed with the feet at ${sent[0]}, clear of the cell's top at 2`);
});

test('a block placed anywhere else, or beside the bot while it stands, goes at once', async () => {
    const bot = new EventEmitter();
    bot.entity = { position: new Vec3(0.5, 1.2, 0.5), velocity: new Vec3(0, 0.3, 0), onGround: false };
    let calls = 0;
    bot.placeBlock = async () => { calls++; };
    placeClear(bot);
    await bot.placeBlock({ position: new Vec3(3, 0, 0) }, new Vec3(0, 1, 0)); // a cell beside the bot
    bot.entity.onGround = true;
    await bot.placeBlock({ position: new Vec3(-1, 1, 0) }, new Vec3(1, 0, 0)); // standing, against the side of a block
    assert.equal(calls, 2);
    assert.ok(bodyInCell(new Vec3(0.5, 1.2, 0.5), new Vec3(0, 1, 0)));
    assert.ok(!bodyInCell(new Vec3(0.5, 2.1, 0.5), new Vec3(0, 1, 0)));
    assert.ok(!bodyInCell(new Vec3(1.9, 1, 0.5), new Vec3(0, 1, 0)));
});
