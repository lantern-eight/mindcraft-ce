// SPDX-License-Identifier: CC0-1.0
// The idle look-around that fair play puts in idle_staring's place: a look at a mob is held, then turned away
// from, then come back to, a few times; with nothing to look at, the bot turns to the way it has looked at
// least lately; a glance has the head while it lasts. And the look about of a bot that waits for something.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { createIdleLook, createWaitingLook } from '../../src/agent/fairplay/idle_look.js';
import { watchLooks, looksOf } from '../../src/agent/perception/look_around.js';
import { screenOf } from '../../src/agent/perception/sight.js';

function idler({ mobs = [], narrow = true } = {}) {
    let t = 1_000_000;
    const now = () => t;
    const bot = new EventEmitter();
    const did = [];
    Object.assign(bot, {
        registry: {}, entity: { position: new Vec3(0.5, 64, 0.5), yaw: 0, pitch: 0, height: 1.8 },
        entities: Object.fromEntries(mobs.map(m => [m.id, m])), nearestEntity: () => null,
        look: (yaw, pitch) => { bot.entity.yaw = yaw; bot.entity.pitch = pitch; did.push(['look', yaw]); },
        lookAt: point => did.push(['at', Math.round(point.x), Math.round(point.y * 10) / 10]),
    });
    bot.entities[0] = bot.entity;
    watchLooks(bot, { getScreen: () => (narrow ? screenOf(bot.entity.yaw, bot.entity.pitch, 70) : null), now });
    const { mode } = createIdleLook({ now, random: () => 0.5 });
    const agent = { bot };
    return { bot, did, now, step: ms => { t += ms; mode.update(agent); }, advance: ms => { t += ms; } };
}

test('a mob in view is looked at, held, looked away from, and after a few looks left alone', () => {
    const cow = { id: 5, name: 'cow', type: 'animal', height: 1.4, position: new Vec3(0.5, 64, -5.5) };
    const { did, step } = idler({ mobs: [cow] });
    step(0);
    assert.deepEqual(did.at(-1), ['at', 1, 65.4], 'looked at the cow\'s head');
    step(1000);
    assert.equal(did.at(-1)[0], 'at', 'still holding the look, following it');
    step(2000); // the hold (2.5 s with this random) is over
    assert.equal(did.at(-1)[0], 'look', 'looked away');
    // Each new look at the cow begins after a look elsewhere. Three, then none for a while.
    const starts = () => did.filter((d, i) => d[0] === 'at' && (i === 0 || did[i - 1][0] !== 'at')).length;
    for (let i = 0; i < 37; i++) step(1000);
    assert.equal(starts(), 3, 'three looks at the cow in its first forty seconds');
    for (let i = 0; i < 10; i++) step(1000);
    assert.equal(starts(), 4, 'and after a rest, it is looked at again');
});

test('an item lying at its feet, a boat or an arrow is no mob to look at', () => {
    const item = { id: 7, name: 'item', type: 'other', height: 0.25, position: new Vec3(0.5, 64, 0.5) };
    const arrow = { id: 8, name: 'arrow', type: 'projectile', height: 0.5, position: new Vec3(0.5, 64, -3.5) };
    const { did, step } = idler({ mobs: [item, arrow] });
    step(0);
    assert.ok(!did.some(d => d[0] === 'at'), `it looked at no item: ${JSON.stringify(did)}`);
});

test('with two mobs in view it looks between them, so neither is turned off the screen', () => {
    const west = { id: 5, name: 'zombie', type: 'hostile', height: 1.95, position: new Vec3(-5.5, 64, 0.5) };
    const north = { id: 6, name: 'zombie', type: 'hostile', height: 1.95, position: new Vec3(0.5, 64, -5.5) };
    const { did, step } = idler({ mobs: [west, north] });
    step(0);
    assert.deepEqual(did.at(-1), ['at', -2, 66], 'at the middle of the two (x -2.5)');
});

test('through a player\'s screen, a hostile mob in view holds the gaze where it is', () => {
    const zombie = { id: 5, name: 'zombie', type: 'hostile', height: 1.95, position: new Vec3(3.5, 64, -6.5) };
    const { bot, did, step } = idler({ mobs: [zombie] });
    bot.registry.entitiesByName = { zombie: { type: 'hostile' } };
    for (let i = 0; i < 10; i++) step(1000);
    assert.deepEqual(did, []);
});

test('with nothing in view, it turns to the way it has looked at least lately, and covers the circle', () => {
    const { bot, did, step } = idler();
    const headings = new Set();
    for (let i = 0; i < 12; i++) { step(2000); headings.add(Math.round(((bot.entity.yaw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) / (Math.PI / 4)) % 8); }
    assert.ok(did.length >= 6, `${did.length} looks`);
    assert.ok(headings.size >= 3, `faced ${headings.size} ways`);
    assert.equal(looksOf(bot).unseen({ freshMs: 30_000 }).length, 0, 'every way looked at within half a minute');
});

test('a glance has the head while it holds, and turns never come closer than 600 ms', () => {
    const { bot, did, step } = idler();
    looksOf(bot).holdUntil = 1_000_000 + 5000;
    step(3000);
    assert.equal(did.length, 0, 'held by the glance');
    step(3000);
    assert.equal(did.length, 1);
    step(100);
    step(100);
    assert.equal(did.length, 1, 'not again within 600 ms');
});

// ---- While the bot waits for something ----

function waiter(options) {
    const made = idler(options), look = createWaitingLook({ now: made.now, random: () => 0.5 });
    const at = [];
    return { ...made, at, wait(ms, round = 500) {
        for (let gone = 0; gone < ms; gone += round) { const before = made.did.length; look(made.bot); if (made.did.length > before) at.push(made.now()); made.advance(round); }
    } };
}

test('a bot that waits turns its head every two to three seconds, and has looked every way within ten', () => {
    const { bot, did, at, wait } = waiter();
    wait(2000);
    assert.equal(did.length, 0, 'a short wait leaves it facing what it is at');
    wait(28_000);
    assert.ok(did.length >= 9 && did.length <= 14, `${did.length} looks in half a minute`);
    assert.ok(at.slice(1).every((t, i) => t - at[i] >= 2000 && t - at[i] <= 3500), `${at.map(t => t - at[0])}`);
    assert.equal(looksOf(bot).unseen({ freshMs: 11_000 }).length, 0);
});

test('a look cut off as the wait is stopped bothers nobody', async () => {
    const { bot, did, wait } = waiter(), turn = bot.look, unheard = [];
    // As the bot's actions have it: a turn takes a while, and each step of it is refused once its action is stopped.
    bot.look = (...to) => { turn(...to); return Promise.reject(new Error('Stopped: a stop was asked for.')); };
    const hear = reason => unheard.push(reason.message);
    process.on('unhandledRejection', hear);
    wait(6000);
    await new Promise(resolve => setImmediate(resolve));
    process.off('unhandledRejection', hear);
    assert.ok(did.length > 0);
    assert.deepEqual(unheard, []);
});

test('a wait whose rounds are two seconds long is looked about in too', () => {
    const { did, wait } = waiter();
    wait(30_000, 2000);
    assert.ok(did.length >= 6, `${did.length} looks`);
});

test('a bot that waits keeps its eyes on a hostile mob in view, and looks on once it is gone', () => {
    const zombie = { id: 5, name: 'zombie', type: 'hostile', height: 1.95, position: new Vec3(3.5, 64, -6.5) };
    const { bot, did, wait } = waiter({ mobs: [zombie] });
    bot.registry.entitiesByName = { zombie: { type: 'hostile' } };
    wait(20_000);
    assert.equal(did.length, 0);
    delete bot.entities[5];
    wait(1000);
    assert.equal(did.length, 1);
});

test('no look about while a glance has the head, while the bot walks, or seeing all around', () => {
    const glancing = waiter();
    looksOf(glancing.bot).holdUntil = glancing.now() + 10_000;
    glancing.wait(9000);
    assert.equal(glancing.did.length, 0);
    const walking = waiter();
    walking.bot.pathfinder = { isMoving: () => true };
    walking.wait(9000);
    assert.equal(walking.did.length, 0);
    const wide = waiter({ narrow: false });
    wide.wait(9000);
    assert.equal(wide.did.length, 0);
});

test('a wait that begins later is a new one, and is left alone at first too', () => {
    const { did, advance, wait } = waiter();
    wait(1000);
    advance(60_000);
    wait(2000);
    assert.equal(did.length, 0);
    wait(1000);
    assert.equal(did.length, 1);
});
