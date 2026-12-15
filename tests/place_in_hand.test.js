// SPDX-License-Identifier: CC0-1.0
// A click to place goes out only while the bot still holds what it meant to place (library/place_in_hand.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import { placeInHand, clickPointOf, BEDROCK_HALVES } from '../src/agent/library/place_in_hand.js';

/** A bot whose placing records its clicks, and whose look runs `during` before it is done. */
function placer({ during = () => {}, canSkipLook = true, halves } = {}) {
    const clicks = [], looks = [];
    const bot = {
        heldItem: { type: 7, name: 'cobblestone' },
        lookAt: async (point, force) => { looks.push({ point, force }); await during(bot); },
        _genericPlace: async (block, face, options) => { clicks.push({ block, face, options, held: bot.heldItem?.name ?? null }); return block.position; },
    };
    placeInHand(bot, { canSkipLook, ...(halves ? { halves } : {}) });
    return { bot, clicks, looks };
}
const floor = { position: new Vec3(3, 63, -2) };
const UP = new Vec3(0, 1, 0), NORTH = new Vec3(0, 0, -1);

test('the bot looks at the point it will click, and then clicks without looking again', async () => {
    const { bot, clicks, looks } = placer();
    await bot._genericPlace(floor, UP, { swingArm: 'right' });
    assert.deepEqual(looks.map(look => [look.point.x, look.point.y, look.point.z]), [[3.5, 64, -1.5]]);
    assert.equal(clicks.length, 1);
    assert.equal(clicks[0].options.forceLook, 'ignore');
    assert.equal(clicks[0].options.swingArm, 'right');
});

test('when the hand changes during the look, no click goes out', async () => {
    const { bot, clicks } = placer({ during: b => { b.heldItem = { type: 9, name: 'iron_pickaxe' }; } });
    await assert.rejects(() => bot._genericPlace(floor, UP, {}), /no longer in hand/);
    assert.deepEqual(clicks, []);
    const emptied = placer({ during: b => { b.heldItem = null; } });
    await assert.rejects(() => emptied.bot._genericPlace(floor, UP, {}), /no longer in hand/);
    assert.deepEqual(emptied.clicks, []);
});

test('a click that uses a block and places nothing (Bedrock\'s activateBlock, a bucket filled) is left as it was', async () => {
    const { bot, clicks, looks } = placer({ during: b => { b.heldItem = { type: 9, name: 'iron_pickaxe' }; } });
    await bot._genericPlace(floor, NORTH, { swingArm: 'right', itemUseLifecycle: false });
    assert.deepEqual(looks, []);
    assert.equal(clicks.length, 1);
    assert.deepEqual(clicks[0].options, { swingArm: 'right', itemUseLifecycle: false });
});

test('a placing told not to look, or from the off-hand, is left as it was', async () => {
    const { bot, clicks, looks } = placer({ during: b => { b.heldItem = null; } });
    await bot._genericPlace(floor, UP, { forceLook: 'ignore', delta: new Vec3(0.2, 1, 0.3) });
    await bot._genericPlace(floor, UP, { offhand: true });
    assert.deepEqual(looks, []);
    assert.equal(clicks.length, 2);
    assert.equal(clicks[1].options.forceLook, undefined);
});

test('where the placing can\'t be told not to look, it is handed its options as they came', async () => {
    const { bot, clicks, looks } = placer({ canSkipLook: false, halves: BEDROCK_HALVES });
    await bot._genericPlace(floor, NORTH, { half: 'top' });
    assert.deepEqual([looks[0].point.x, looks[0].point.y, looks[0].point.z], [3.5, 63.9, -2], 'the point Bedrock\'s placing clicks for a top half');
    assert.deepEqual(clicks[0].options, { half: 'top' });
});

test('the point clicked: the middle of the face, a half moved on a side face only, or the point given', () => {
    assert.deepEqual(clickPointOf(UP), new Vec3(0.5, 1, 0.5));
    assert.deepEqual(clickPointOf(NORTH, { half: 'top' }), new Vec3(0.5, 0.75, 0));
    assert.deepEqual(clickPointOf(NORTH, { half: 'bottom' }), new Vec3(0.5, 0.25, 0));
    assert.deepEqual(clickPointOf(UP, { half: 'bottom' }), new Vec3(0.5, 1, 0.5), 'a top face has no half to pick');
    assert.deepEqual(clickPointOf(NORTH, { delta: new Vec3(0.1, 0.2, 0), half: 'top' }), new Vec3(0.1, 0.2, 0));
});
