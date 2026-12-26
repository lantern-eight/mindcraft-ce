// SPDX-License-Identifier: CC0-1.0
// What a second of the bot's time counts as.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVITIES, activityOf, STANDS_S, Tally } from '../../src/agent/run_log/activity.js';

const of = moment => activityOf({ alive: true, ...moment });

test('each kind of time is told from how the bot stands', () => {
    const cases = {
        working: { action: 'action:collectBlocks', handsBusy: true },
        walking: { action: 'action:goToCoordinates', speed: 4.3, onRoute: true },
        thinking: { asking: true },
        hiding: { sleeping: true, action: 'action:goToBed' },
        danger: { action: 'mode:self_defense', speed: 5 },
        stuck: { action: 'action:goToCoordinates', onRoute: true, stillFor: STANDS_S },
        idle: {},
        dead: { alive: false, action: 'action:goToCoordinates' },
    };
    assert.deepEqual(Object.keys(cases).sort(), [...ACTIVITIES].sort());
    for (const [activity, moment] of Object.entries(cases)) assert.equal(of(moment), activity);
});

test('a request that is out while the bot acts does not make it thinking', () => {
    assert.equal(of({ action: 'action:smeltItem', asking: true }), 'working');
});

test('a walk that digs its way is working, and is not stuck however long it stands', () => {
    assert.equal(of({ action: 'action:goToCoordinates', onRoute: true, handsBusy: true, stillFor: 60, speed: 0.2 }), 'working');
});

test('standing long at something that is no walk is work, not stuck', () => {
    assert.equal(of({ action: 'action:smeltItem', stillFor: 300 }), 'working');
});

test('getting unstuck is stuck, whoever does it', () => {
    assert.equal(of({ action: 'mode:unstuck', speed: 4 }), 'stuck');
    assert.equal(of({ action: 'action:goToCoordinates', gettingUnstuck: true, speed: 4 }), 'stuck');
});

test('a night counts as hiding: making the shelter, and sitting in it with nothing under way', () => {
    assert.equal(of({ action: 'action:shelter' }), 'hiding');
    assert.equal(of({ action: 'mode:nights', speed: 4 }), 'hiding');
    assert.equal(of({ shutIn: true, asking: true }), 'hiding');
    assert.equal(of({ shutIn: true, action: 'action:craftRecipe' }), 'working');
});

test('the modes that save the bot\'s life count as danger', () => {
    for (const mode of ['self_preservation', 'cowardice', 'aggression', 'creeper_safety', 'mob_safety', 'lava_safety', 'drowning_safety', 'freezing_safety'])
        assert.equal(of({ action: `mode:${mode}` }), 'danger', mode);
    for (const mode of ['hunting', 'item_collecting', 'field_tending']) assert.equal(of({ action: `mode:${mode}` }), 'working', mode);
});

test('a tally hands out each stretch once', () => {
    const tally = new Tally();
    tally.add('walking', 1000);
    tally.add('walking', 500);
    tally.add('idle', 1000);
    assert.deepEqual(tally.take(), { walking: 1500, idle: 1000 });
    assert.deepEqual(tally.take(), {});
});
