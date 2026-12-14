// SPDX-License-Identifier: CC0-1.0
// Tending a field on the bot's own idea: which field, when, and that a try isn't repeated on a beat.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { AFTER_FAILURE_MS, AGAIN_MS, LOW_FOOD, fieldKey, fieldToTend, foodPoints } from '../../src/agent/farming/own_idea.js';
import { fieldTendingMode } from '../../src/agent/farming/mode.js';
import { ME, createFieldBook } from '../../src/agent/farming/field_book.js';
import { SELF_PROMPTER } from '../../src/agent/self_prompting/points.js';
import { answer } from '../helpers/slots.js';

const field = (over = {}) => ({ cx: 0, cy: 4, cz: 0, crop: 'wheat', count: 10, ripe: 6, distance: 10,
    min: { x: 3, y: 70, z: -2 }, max: { x: 9, y: 70, z: 2 }, x: 6, y: 70, z: 0, ...over });
const mine = () => true;

test('food points count what can be eaten, and leave out what poisons', () => {
    const foods = { bread: { foodPoints: 5 }, carrot: { foodPoints: 3 }, rotten_flesh: { foodPoints: 4 }, chicken: { foodPoints: 2 } };
    assert.equal(foodPoints({ bread: 2, carrot: 3, rotten_flesh: 10, chicken: 4, dirt: 64 }, foods), 19);
    assert.equal(foodPoints({}, foods), 0);
});

test('a mostly ripe field of its own is tended; a field mostly young is not, unless food is low', () => {
    assert.deepEqual(fieldToTend({ fields: [field()], mayTend: mine, food: 100, now: 0 })?.why, 'ripe');
    const young = field({ ripe: 2 });
    assert.equal(fieldToTend({ fields: [young], mayTend: mine, food: 100, now: 0 }), null);
    assert.equal(fieldToTend({ fields: [young], mayTend: mine, food: LOW_FOOD - 1, now: 0 })?.why, 'food');
    assert.equal(fieldToTend({ fields: [field({ ripe: 0 })], mayTend: mine, food: 0, now: 0 }), null, 'nothing ripe is nothing to go for');
    assert.equal(fieldToTend({ fields: [field({ count: 2, ripe: 2 })], mayTend: mine, food: 100, now: 0 }), null, 'two plants are not worth the walk');
});

test('only a field it may tend unasked, near enough, the nearest mostly ripe one first', () => {
    assert.equal(fieldToTend({ fields: [field()], mayTend: () => false, food: 0, now: 0 }), null);
    assert.equal(fieldToTend({ fields: [field({ distance: 60 })], mayTend: mine, food: 100, now: 0 }), null);
    const near = field({ cx: 1, distance: 5, ripe: 2 }), far = field({ cx: 2, distance: 20 }), nearer = field({ cx: 3, distance: 15 });
    assert.equal(fieldToTend({ fields: [near, far, nearer], mayTend: mine, food: 100, now: 0 }).field, nearer);
});

test('a field it went to is left for a while, and longer after a round there failed', () => {
    const f = field();
    const tried = new Map([[fieldKey(f), { at: 0, failed: false }]]);
    assert.equal(fieldToTend({ fields: [f], mayTend: mine, food: 100, now: AGAIN_MS - 1, tried }), null);
    assert.ok(fieldToTend({ fields: [f], mayTend: mine, food: 100, now: AGAIN_MS, tried }));
    tried.set(fieldKey(f), { at: 0, failed: true });
    assert.equal(fieldToTend({ fields: [f], mayTend: mine, food: 100, now: AGAIN_MS, tried }), null);
    assert.ok(fieldToTend({ fields: [f], mayTend: mine, food: 100, now: AFTER_FAILURE_MS, tried }));
});

// The mode with a stand-in round and walk, a remembered field, and a field book.
function modeScene({ owner = ME, fields = [field()], selfPrompting = false } = {}) {
    const book = createFieldBook({ scope: 'test' });
    const cells = [];
    for (let x = 3; x <= 9; x++) for (let z = -2; z <= 2; z++) cells.push({ x, y: 69, z });
    if (owner) book.mark(cells, { owner });
    let time = 0;
    const rounds = [], walks = [];
    const { mode, tried } = fieldTendingMode({
        book: () => book, memory: () => ({ fieldsNear: () => fields }), clock: () => time,
        tend: async (bot, options) => { rounds.push(options); return { status: 'ok', text: 'tended' }; },
        walk: async (bot, at) => { walks.push(at); },
    });
    const bot = { entity: { position: new Vec3(0, 70, 0) }, inventory: { slots: [] }, registry: { foodsByName: {} }, modes: { behavior_log: '' } };
    const agent = {
        name: 'Farmer', bot, shut_up: true,
        actions: { runAction: async (label, fn) => { agent.label = label; await fn(); return { success: true }; } },
    };
    if (selfPrompting) answer(agent, SELF_PROMPTER, { isActive: () => true });
    return { mode, tried, agent, rounds, walks, tick: async (ms = 6000) => { time += ms; await mode.update(agent); } };
}

test('idle, the mode tends a mostly ripe field of the bot\'s own as an action of its own, with no one behind it', async () => {
    const { agent, rounds, walks, tick } = modeScene();
    await tick();
    assert.equal(rounds.length, 1);
    assert.equal(agent.label, 'mode:field_tending');
    assert.deepEqual(rounds[0].behind, { asked: false, by: null });
    assert.equal(walks[0].x, 6, 'it walked to the field first');
    assert.match(agent.bot.modes.behavior_log, /Tending my field at 6, 70, 0: it was mostly ripe/);
    assert.match(agent.bot.modes.behavior_log, /\ntended\n$/, 'and the round\'s report follows, for the model');
    await tick();
    assert.equal(rounds.length, 1, 'and does not go again a moment later');
});

test('the mode leaves a stranger\'s field, a field nobody spoke for, and a goal the bot is pursuing', async () => {
    for (const scene of [modeScene({ owner: 'Alex' }), modeScene({ owner: null }), modeScene({ selfPrompting: true })]) {
        await scene.tick();
        assert.equal(scene.rounds.length, 0);
    }
});

test('the walk to a remembered field ends at its edge, never on it', async () => {
    const { nearFieldGoal } = await import('../../src/agent/farming/tend.js');
    const f = field(); // 7 by 5, water in the middle at 6, 0
    const goal = nearFieldGoal(f);
    const reach = Math.sqrt(goal.rangeSq);
    for (const x of [f.min.x, f.max.x + 1]) for (const z of [f.min.z, f.max.z + 1]) {
        assert.ok(Math.hypot(x - goal.x, z - goal.z) <= reach - 2, `the corner ${x}, ${z} is well inside the circle`);
    }
    assert.equal(Math.sqrt(nearFieldGoal({ x: 0, y: 0, z: 0 }).rangeSq), 4, 'a field without a box: four blocks, as before');
});
