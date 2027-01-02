// SPDX-License-Identifier: CC0-1.0
// A Bedrock dig counts its break a tick at a time, each tick at the speed the bot has then, as a player's client
// does: a bot standing on the bottom of a pool, bobbing up off it for a tick as the dig begins, breaks the block in
// the time standing on the bottom takes. Breaking off the ground is five times slower, and the bob would otherwise
// set the whole dig at that speed, long enough to drown under a lid of ice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { Vec3 } from 'vec3';
import { needsBedrockLibraries } from '../helpers/bedrock_libraries.js';

const require = createRequire(import.meta.url);

// A stand-in bot with Bedrock's dig: the block goes to air once the dig says the break is done (predict_break).
function diggingBot({ offGroundUntilMs }) {
    const inject = require('mineflayer/lib/bedrock_plugins/digging.js');
    const bot = new EventEmitter();
    const began = Date.now();
    bot.game = { gameMode: 'survival' };
    bot.heldItem = null;
    bot.entity = { position: new Vec3(0.5, 0, 0.5), isInWater: true, effects: {} };
    Object.defineProperty(bot.entity, 'onGround', { get: () => Date.now() - began >= offGroundUntilMs });
    let broken = false;
    const actions = [];
    bot._queueBlockAction = (...queued) => {
        for (const action of queued) {
            actions.push(action.action);
            if (action.action === 'predict_break') broken = true;
        }
    };
    // Standing on the bottom it takes 200 ms; off the ground, five times that.
    const ice = { name: 'ice', position: new Vec3(0, 2, 0), digTime: (held, creative, inWater, offGround) => (offGround ? 1000 : 200) };
    bot.blockAt = () => (broken ? { name: 'air' } : ice);
    inject(bot);
    return { bot, ice, actions };
}

// The dig's timers don't hold the process open (they are unref'd), so the test holds it while it waits.
async function timed(dig) {
    const hold = setInterval(() => {}, 1000);
    const began = Date.now();
    try {
        assert.equal(await dig(), true);
        return Date.now() - began;
    } finally {
        clearInterval(hold);
    }
}

test('a tick off the ground as the dig begins slows that tick, not the whole dig', { skip: needsBedrockLibraries }, async () => {
    const { bot, ice, actions } = diggingBot({ offGroundUntilMs: 60 });
    const took = await timed(() => bot.dig(ice, false));
    assert.ok(took < 600, `the dig took ${took} ms, as if the whole of it were off the ground`);
    assert.equal(actions[0], 'start_break');
    assert.ok(actions.includes('predict_break'));
});

test('a dig off the ground the whole way still takes the off-ground time', { skip: needsBedrockLibraries }, async () => {
    const { bot, ice } = diggingBot({ offGroundUntilMs: Infinity });
    const took = await timed(() => bot.dig(ice, false));
    assert.ok(took >= 950, `the dig took ${took} ms`);
});

test('water slows a dig only with the eyes under it', { skip: needsBedrockLibraries }, () => {
    const { bot } = diggingBot({ offGroundUntilMs: 0 });
    const ice = { name: 'ice', position: new Vec3(0, 2, 0), digTime: (held, creative, inWater) => (inWater ? 1000 : 200) };
    bot.entity.eyeHeight = 1.62;
    const waterUpTo = top => { bot.blockAt = ({ y }) => ({ name: y < top ? 'water' : 'air' }); };
    waterUpTo(1);
    assert.equal(bot.digTime(ice), 200, 'afloat, with the head out');
    waterUpTo(2);
    assert.equal(bot.digTime(ice), 1000, 'under water');
});
