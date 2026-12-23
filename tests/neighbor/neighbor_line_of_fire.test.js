// SPDX-License-Identifier: CC0-1.0
// An arrow is a hit on whatever it meets first: a bow is let go only when that is not a player or a mob the
// good-neighbor rules spare (line_of_fire.js, enforce.js guardShots: an observer of ACTIVATE_ITEM and the
// `protect` band of DEACTIVATE_ITEM).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { arrowSpeed, firstHit } from '../../src/agent/neighbor/line_of_fire.js';
import { guardShots } from '../../src/agent/neighbor/enforce.js';
import { Refusal } from '../../src/agent/framework/index.js';
import { ACTIVATE_ITEM } from '../../src/agent/body/points.js';
import { itemInUse } from '../../src/agent/hand.js';
import { startTickPhase } from '../../src/utils/tick.js';
import { attach } from '../helpers/attach.js';
import { installReflexes } from '../helpers/tick_reflexes.js';
import '../../src/agent/bedrock/edition.js'; // registers the Bedrock edition

const EAST = -Math.PI / 2; // mineflayer's yaw facing +x
const at = (x, y, z) => ({ x, y, z });
const mob = (name, x, z = 0.5, { y = 70, width = 0.6, height = 1.8 } = {}) => ({ id: `${name}@${x},${z}`, name, position: at(x, y, z), width, height });
const open = () => false;
const eye = at(0.5, 71.52, 0.5);

test('a full draw takes the arrow at three blocks a tick, a short one slower, a tap not at all', () => {
    assert.equal(arrowSpeed(1000), 3);
    assert.equal(arrowSpeed(2000), 3);
    assert.equal(arrowSpeed(500), 1.25);
    assert.equal(arrowSpeed(0), 0);
});

test('the arrow hits the first one on its way', () => {
    const player = { ...mob('player', 5.5), type: 'player' };
    const skeleton = mob('skeleton', 12.5);
    assert.equal(firstHit({ from: eye, yaw: EAST, pitch: 0, speed: 3, entities: [skeleton, player], solidAt: open }), player);
    assert.equal(firstHit({ from: eye, yaw: EAST, pitch: 0, speed: 3, entities: [skeleton], solidAt: open }), skeleton);
});

test('one beside the way is passed by, one behind a wall is not reached', () => {
    const aside = { ...mob('player', 5.5, 3.5), type: 'player' };
    const skeleton = mob('skeleton', 12.5);
    assert.equal(firstHit({ from: eye, yaw: EAST, pitch: 0, speed: 3, entities: [aside, skeleton], solidAt: open }), skeleton);
    const wall = (x, y, z) => x === 8 && y >= 70 && y <= 73;
    assert.equal(firstHit({ from: eye, yaw: EAST, pitch: 0, speed: 3, entities: [skeleton], solidAt: wall }), null);
});

test('the arrow falls as it flies: aimed level at a mob far off, it drops under one standing on the way at its height', () => {
    // At 30 blocks a level shot has fallen well over a block: a mob there with its feet at eye height is missed.
    const high = mob('blaze', 30.5, 0.5, { y: 71.6, height: 1.8 });
    assert.equal(firstHit({ from: eye, yaw: EAST, pitch: 0, speed: 3, entities: [high], solidAt: open }), null);
    const low = mob('zombie', 30.5, 0.5, { y: 68.5 });
    assert.equal(firstHit({ from: eye, yaw: EAST, pitch: 0, speed: 3, entities: [low], solidAt: open }), low);
});

function bowBot({ entities, held = 'bow', bedrock = false, reflexes = false }) {
    const bot = new EventEmitter();
    const sent = [];
    Object.assign(bot, {
        entity: { id: 0, position: at(0.5, 70, 0.5), eyeHeight: 1.62, yaw: EAST, pitch: 0 },
        heldItem: { name: held }, quickBarSlot: 0, usingHeldItem: false,
        dig() {}, attack() {},
        activateItem() { this.usingHeldItem = true; sent.push('draw'); },
        deactivateItem() { this.usingHeldItem = false; sent.push('loose'); },
        setQuickBarSlot(slot) { this.quickBarSlot = slot; sent.push(`slot ${slot}`); },
    });
    if (bedrock) {
        // The pinned Bedrock library keeps its own flag, read through a getter that can't be set.
        bot.registry = { version: { type: 'bedrock' } };
        delete bot.usingHeldItem;
        Object.defineProperty(bot, 'usingHeldItem', { configurable: true, get() { return !!bot._usingItem; } });
        bot.activateItem = function () { this._usingItem = true; sent.push('draw'); };
        bot.deactivateItem = function () { this._usingItem = false; sent.push('loose'); };
    }
    if (reflexes) {
        // Mindcraft-CE's tick reflexes, which keep the hand's record, set up first, as the agent's list has them.
        Object.assign(bot, { health: 20, game: { gameMode: 'survival' }, setControlState() {}, getControlState: () => false });
        startTickPhase(bot, 'early');
        startTickPhase(bot, 'late');
        installReflexes(bot);
    }
    let clock = 0;
    const held_ = [];
    bot.on('shot_held', event => held_.push(event));
    const rule = { refusal: entity => (entity.type === 'player' || entity.kept ? { who: entity.name, text: 'it is spared', hint: 'Leave it be.' } : null) };
    const stop = attach(bot, ctx => { guardShots(ctx, rule, { entitiesNear: () => entities, solidAt: open, now: () => clock }); return ctx.stop; });
    return { bot, sent, held: held_, stop, wait: ms => { clock += ms; } };
}

test('a player in the line of fire: the draw is put down, no arrow is let go', () => {
    const player = { ...mob('player', 5.5), type: 'player' };
    const { bot, sent, held, wait, stop } = bowBot({ entities: [player, mob('skeleton', 12.5)] });
    bot.activateItem();
    wait(1000);
    bot.deactivateItem();
    assert.deepEqual(sent, ['draw', 'slot 1', 'slot 0']);
    assert.equal(bot.usingHeldItem, false);
    assert.equal(held.length, 1);
    assert.equal(held[0].entity, player);
    stop();
});

test('on Bedrock, where the in-use flag can only be read, the draw is put down all the same, and said', () => {
    const player = { ...mob('player', 5.5), type: 'player' };
    const { bot, sent, held, wait, stop } = bowBot({ entities: [player, mob('skeleton', 12.5)], bedrock: true });
    bot.activateItem();
    wait(1000);
    bot.deactivateItem();
    assert.deepEqual(sent, ['draw', 'slot 1', 'slot 0']);
    assert.equal(bot.usingHeldItem, false);
    assert.equal(held.length, 1);
    stop();
});

test('a clear line: the arrow is let go', () => {
    const { bot, sent, wait, stop } = bowBot({ entities: [{ ...mob('player', 5.5, 4.5), type: 'player' }, mob('skeleton', 12.5)] });
    bot.activateItem();
    wait(1000);
    bot.deactivateItem();
    assert.deepEqual(sent, ['draw', 'loose']);
    stop();
});

test('a spared mob as the target: no arrow is let go at it', () => {
    const named = { ...mob('skeleton', 12.5), kept: true };
    const { bot, sent, wait, stop } = bowBot({ entities: [named] });
    bot.activateItem();
    wait(1000);
    bot.deactivateItem();
    assert.deepEqual(sent, ['draw', 'slot 1', 'slot 0']);
    stop();
});

test('a spared mob behind the target is not asked about: the target takes the arrow', () => {
    const named = { ...mob('skeleton', 20.5), kept: true };
    const { bot, sent, wait, stop } = bowBot({ entities: [named, mob('zombie', 8.5)] });
    bot.activateItem();
    wait(1000);
    bot.deactivateItem();
    assert.deepEqual(sent, ['draw', 'loose']);
    stop();
});

test('anything but a bow is let go as it was, and the guard comes off', () => {
    const player = { ...mob('player', 5.5), type: 'player' };
    const shield = bowBot({ entities: [player], held: 'shield' });
    shield.bot.activateItem();
    shield.bot.deactivateItem();
    assert.deepEqual(shield.sent, ['draw', 'loose']);
    shield.stop();

    const bow = bowBot({ entities: [player] });
    bow.stop();
    bow.bot.activateItem();
    bow.wait(1000);
    bow.bot.deactivateItem();
    assert.deepEqual(bow.sent, ['draw', 'loose'], 'unguarded once stopped');
});

test('a draw refused before it goes out is no draw: the let-go after it is not judged', () => {
    const player = { ...mob('player', 5.5), type: 'player' };
    const { bot, sent, wait, stop } = bowBot({ entities: [player] });
    const refuse = attach(bot, ctx => {
        ctx.intercept(ACTIVATE_ITEM, 'protect', () => { throw new Refusal('not now', { code: 'test' }); });
        return ctx.stop;
    });
    assert.throws(() => bot.activateItem(), error => error.code === 'test');
    refuse();
    wait(1000);
    bot.deactivateItem();
    assert.deepEqual(sent, ['loose'], 'nothing was drawn, so nothing is held back');
    stop();
});

test('a draw put down leaves the hand free: the hand\'s record watches the let-go however it ends', () => {
    const player = { ...mob('player', 5.5), type: 'player' };
    const { bot, held, wait, stop } = bowBot({ entities: [player], reflexes: true });
    bot.activateItem();
    assert.equal(itemInUse(bot), 'use');
    wait(1000);
    bot.deactivateItem();
    assert.equal(held.length, 1);
    assert.equal(itemInUse(bot), null);
    stop();
});
