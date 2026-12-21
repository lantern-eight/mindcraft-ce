// SPDX-License-Identifier: CC0-1.0
// On Bedrock the server takes a placement only when the held item sent with the click matches its own record of
// the stack. A bot that digs its dirt pillar down and pillars up again picks the dirt up as it clicks: the server's
// stack has grown, the bot's update hasn't come yet, and the click places nothing. A player clicks again. So a
// refusal while the held stack changes, or just after, is clicked again once the stack has settled and the bot's
// body is clear of the cell; one with the stack as it was still throws, after one click.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { Vec3 } from 'vec3';
import { needsBedrockLibraries } from '../helpers/bedrock_libraries.js';

const require = createRequire(import.meta.url);

const AIR = { type: 0, name: 'air' };
const DIRT = { type: 1, name: 'dirt' };

// A stand-in bot with Bedrock's placeBlock: its clicks are answered as the server answers, the clicked block's
// update and then the placed one's. `accept(click)` says whether the server places the block for that click.
function placingBot({ accept, onClick = () => {} }) {
    const inject = require('mineflayer/lib/plugins/place_block.js');
    const bot = new EventEmitter();
    bot.setMaxListeners(0);
    bot.heldItem = { type: 1, name: 'dirt', count: 6 };
    // Standing on its pillar's next block up, clear of the cell it places into.
    bot.entity = { position: new Vec3(0.5, 72, 0.5), velocity: new Vec3(0, 0, 0), width: 0.6, height: 1.8 };
    const world = new Map();
    bot.blockAt = position => ({ ...(world.get(position.toString()) ?? AIR), position });
    const clicks = [];
    bot._genericPlace = async (reference, face) => {
        const click = { held: bot.heldItem.count, y: bot.entity.position.y };
        clicks.push(click);
        onClick(click, clicks.length);
        const dest = reference.position.plus(face);
        setTimeout(() => {
            const before = bot.blockAt(dest);
            bot.emit(`blockUpdate:${reference.position}`, bot.blockAt(reference.position), bot.blockAt(reference.position));
            if (accept(click)) world.set(dest.toString(), DIRT);
            bot.emit(`blockUpdate:${dest}`, before, bot.blockAt(dest));
        }, 20);
    };
    inject(bot);
    world.set(new Vec3(0, 69, 0).toString(), { type: 2, name: 'stone' });
    return { bot, clicks, placed: () => world.get(new Vec3(0, 70, 0).toString())?.name === 'dirt' };
}

const place = bot => bot.placeBlock(bot.blockAt(new Vec3(0, 69, 0)), new Vec3(0, 1, 0));

test('a click refused as the held stack grows is clicked again once the stack has settled', { skip: needsBedrockLibraries }, async () => {
    // The server already holds 8: two pickups of the dug dirt reach the bot 10 ms and 120 ms after its first click.
    const s = placingBot({
        accept: click => click.held === 8,
        onClick: (click, n) => {
            if (n !== 1) return;
            setTimeout(() => { s.bot.heldItem = { ...s.bot.heldItem, count: 7 }; }, 10);
            setTimeout(() => { s.bot.heldItem = { ...s.bot.heldItem, count: 8 }; }, 120);
        },
    });
    await place(s.bot);
    assert.ok(s.placed(), 'the block stands');
    assert.deepEqual(s.clicks.map(click => click.held), [6, 8], 'clicked again with the stack as it settled, not as it was changing');
});

test('a click refused with the held stack as it was still throws, after one click', { skip: needsBedrockLibraries }, async () => {
    const s = placingBot({ accept: () => false });
    await assert.rejects(place(s.bot), /Server refused to place dirt at \(0, 70, 0\): the block is still air/);
    assert.equal(s.clicks.length, 1);
});

test('a stack that keeps changing is clicked again at most twice', { skip: needsBedrockLibraries }, async () => {
    // Every click's answer comes with one more item picked up, and the server never takes one.
    const s = placingBot({
        accept: () => false,
        onClick: () => { setTimeout(() => { s.bot.heldItem = { ...s.bot.heldItem, count: s.bot.heldItem.count + 1 }; }, 10); },
    });
    await assert.rejects(place(s.bot), /Server refused to place/);
    assert.equal(s.clicks.length, 3);
});

test('a pickup that reaches the bot just after the refusal still has the click go again', { skip: needsBedrockLibraries }, async () => {
    const s = placingBot({
        accept: click => click.held === 7,
        onClick: (click, n) => { if (n === 1) setTimeout(() => { s.bot.heldItem = { ...s.bot.heldItem, count: 7 }; }, 200); },
    });
    await place(s.bot);
    assert.ok(s.placed());
    assert.deepEqual(s.clicks.map(click => click.held), [6, 7]);
});

test('the click goes again only once the bot\'s body is clear of the cell', { skip: needsBedrockLibraries }, async () => {
    // Jumping to place under itself: by the time the stack settles the bot is falling back into the cell, and a
    // click then is refused for the body in the way. It waits for the next jump to lift it clear.
    const s = placingBot({
        accept: click => click.held === 7 && click.y >= 71.3,
        onClick: (click, n) => {
            if (n !== 1) return;
            setTimeout(() => {
                s.bot.heldItem = { ...s.bot.heldItem, count: 7 };
                s.bot.entity.position = new Vec3(0.5, 71.2, 0.5);
                s.bot.entity.velocity = new Vec3(0, -0.15, 0);
            }, 10);
            setTimeout(() => { s.bot.entity.position = new Vec3(0.5, 71.42, 0.5); s.bot.entity.velocity = new Vec3(0, 0.33, 0); }, 700);
        },
    });
    await place(s.bot);
    assert.ok(s.placed());
    assert.deepEqual(s.clicks.map(click => [click.held, click.y]), [[6, 72], [7, 71.42]]);
});
