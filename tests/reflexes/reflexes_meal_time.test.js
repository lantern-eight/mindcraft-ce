// SPDX-License-Identifier: CC0-1.0
// Whether now is a time to eat (meal_time.js): what keeps a hurt bot from its food, for how long, and what has it put down.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import minecraftData from 'minecraft-data';
import { createMealTime, installMealTime, KEEPS_OFF } from '../../src/agent/reflexes/meal_time.js';
import { MEAL_TIME } from '../../src/agent/tick/points.js';
import { initModes } from '../../src/agent/modes.js';
import { ask } from '../../src/agent/framework/index.js';
import { startTickPhase } from '../../src/utils/tick.js';
import { attach } from '../helpers/attach.js';
import { installReflexes } from '../helpers/tick_reflexes.js';
import { GAME_VERSION } from '../helpers/game_version.js';

function at(start = 100_000) {
    let t = start;
    const meal = createMealTime({ now: () => t });
    const facts = { eating: false, busy: false, sheltered: false, mobs: [], archer: null };
    return { meal, later: ms => { t += ms; }, isTime: (more = {}) => meal.isTime({ ...facts, ...more }) };
}
const zombie = (distance, more = {}) => ({ id: 1, distance, canHit: false, ...more });

test('with nothing about it is time to eat, and not in a fight or a run', () => {
    const { isTime } = at();
    assert.equal(isTime(), true);
    assert.equal(isTime({ busy: true }), false);
});

test('no meal is started with a mob within eight blocks, an archer in line, or one aiming that can hit', () => {
    assert.equal(at().isTime({ mobs: [zombie(KEEPS_OFF - 1)] }), false);
    assert.equal(at().isTime({ mobs: [zombie(KEEPS_OFF + 1)] }), true);
    assert.equal(at().isTime({ archer: 5 }), false);
    assert.equal(at().isTime({ mobs: [zombie(20, { canHit: true })] }), false);
});

test('a mob heard close by keeps the bot from a meal for a moment, one in view or far off does not', () => {
    const sound = { subject: 'zombie', direction: 'north', distance: 'close', seen: false };
    const near = at();
    near.meal.hear(sound, true);
    assert.equal(near.isTime(), false);
    near.later(3500);
    assert.equal(near.isTime(), true);
    for (const [more, hostile] of [[{ seen: true }, true], [{ distance: 'near' }, true], [{ subject: 'cow' }, false]]) {
        const { meal, isTime } = at();
        meal.hear({ ...sound, ...more }, hostile);
        assert.equal(isTime(), true, JSON.stringify(more));
    }
});

test('a mob that never comes doesn\'t keep it from eating for ever, until it does come to blows', () => {
    const { meal, later, isTime } = at();
    const mobs = [zombie(5)];
    for (let s = 0; s < 8; s++) { assert.equal(isTime({ mobs }), false, `${s} s`); later(1000); }
    assert.equal(isTime({ mobs }), true, 'behind a wall, it seems');
    assert.equal(isTime({ mobs: [zombie(5), { id: 2, distance: 6 }] }), false, 'another one counts for itself');
    meal.struck(1);
    assert.equal(isTime({ mobs }), false, 'the bot is fighting it');
});

test('one that groans behind a wall does not either', () => {
    const { meal, later, isTime } = at();
    let waited = 0;
    for (; waited < 30; waited++) {
        meal.hear({ subject: 'zombie', direction: 'north', distance: 'close', seen: false }, true);
        if (isTime()) break;
        later(1000);
    }
    assert.ok(waited <= 8, `${waited} s`);
});

test('after a hit there is no meal for a moment, and what was passed over counts again', () => {
    const { meal, later, isTime } = at();
    const mobs = [zombie(5)];
    isTime({ mobs }); later(4000); isTime({ mobs }); later(4500);
    assert.equal(isTime({ mobs }), true);
    meal.felt();
    assert.equal(isTime(), false);
    assert.equal(isTime({ sheltered: true }), false, 'walled in too');
    later(2500);
    assert.equal(isTime(), true);
    assert.equal(isTime({ mobs }), false);
});

test('walled in, what is about outside does not count', () => {
    assert.equal(at().isTime({ sheltered: true, mobs: [zombie(2)], archer: 4 }), true);
});

test('with the food at its mouth the bot eats on while a mob is some way off, and not when it is there', () => {
    const { isTime } = at();
    assert.equal(isTime({ eating: true, mobs: [zombie(6)], archer: 5 }), true);
    assert.equal(isTime({ eating: true, mobs: [zombie(3)] }), false);
    assert.equal(isTime({ eating: true, mobs: [zombie(20, { canHit: true })] }), false);
});

const stops = [];
afterEach(() => { for (const stop of stops.splice(0)) stop(); });

// A bot with an eating plugin whose meal lasts until it is cancelled, or is told to end. `first` sets up what stands before
// the threat reflexes' modules.
function standIn(mobs, more = {}, first = () => {}) {
    const bot = new EventEmitter();
    let over = null;
    Object.assign(bot, {
        food: 12, health: 10, registry: minecraftData(GAME_VERSION), entities: {}, players: {}, game: { dimension: 'overworld', gameMode: 'survival' },
        entity: { position: new Vec3(0, 64, 0), yaw: 0, pitch: 0, onGround: true }, blockAt: position => ({ name: 'air', position, boundingBox: 'empty', shapes: [] }),
        inventory: { items: () => [], slots: {} }, meals: [],
        autoEat: {
            eat: asked => new Promise(resolve => { bot.meals.push(asked?.food?.name ?? null); over = resolve; }),
            cancelEat: () => over?.('put down'),
        },
        ...more,
    });
    first(bot);
    stops.push(attach(bot, ctx => { installMealTime(ctx, { mobs: () => mobs, busy: () => false }); return ctx.stop; }));
    return bot;
}

test('the eating plugin asks the same: it passes up a meal, and puts one down when a mob is there', async () => {
    const mobs = [zombie(5)];
    const bot = standIn(mobs);
    assert.equal(await bot.autoEat.eat({ food: { name: 'bread' } }), false);
    mobs.length = 0;
    await new Promise(resolve => setTimeout(resolve, 400));
    const meal = bot.autoEat.eat({ food: { name: 'bread' } });
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.deepEqual(bot.meals, ['bread']);
    mobs.push(zombie(2));
    assert.equal(await meal, 'put down');
});

test('a starving bot eats all the same, and a golden apple is for just then', async () => {
    const mobs = [zombie(5)];
    const starving = standIn(mobs, { food: 4 });
    void starving.autoEat.eat({ food: { name: 'bread' } });
    const hurt = standIn(mobs);
    void hurt.autoEat.eat({ food: { name: 'golden_apple' } });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual([starving.meals, hurt.meals], [['bread'], ['golden_apple']]);
});

test('with the tick reflexes on the bot too, one rule says when to eat', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: 100_000 });
    const withBoth = more => {
        const at = { id: 1, name: 'zombie', type: 'hostile', metadata: {}, height: 1.95, position: new Vec3(3, 64, 0) };
        let agent = null;
        const bot = standIn([zombie(3)], {
            entities: { 1: at }, usingHeldItem: false, setControlState() {}, getControlState: () => false, look: async () => {}, lookAt: async () => {},
            activateItem() {}, deactivateItem() {}, consume: async () => {}, ...more,
        }, self => { startTickPhase(self, 'early'); startTickPhase(self, 'late'); agent = installReflexes(self); });
        return { bot, agent };
    };
    const eats = async bot => {
        const meal = bot.autoEat.eat({ food: { name: 'bread' } });
        await new Promise(resolve => setImmediate(resolve));
        bot.autoEat.cancelEat();
        return await meal === 'put down';
    };
    const { bot } = withBoth();
    for (let s = 0; s < 8; s++) { assert.equal(await eats(bot), false, `${s} s`); t.mock.timers.tick(1000); }
    assert.equal(await eats(bot), true, 'a zombie that never came');

    const walledIn = withBoth({ blockAt: position => {
        const open = position.x === 0 && position.z === 0 && [64, 65].includes(position.y);
        return { name: open ? 'air' : 'stone', position, boundingBox: open ? 'empty' : 'block', shapes: open ? [] : [[0, 0, 0, 1, 1, 1]] };
    } });
    assert.equal(await eats(walledIn.bot), true, 'behind stone on every side');
    walledIn.agent.actions = { currentActionLabel: 'action:attack' };
    assert.equal(await eats(walledIn.bot), false, 'in an attack it was told to make');
});

test('the meal that heals goes by the answer, a zombie six blocks off', async t => {
    t.mock.method(console, 'log', () => {});
    const mobs = [zombie(6)];
    const bot = standIn(mobs, {
        username: 'Bot', output: '', interrupt_code: false, clearControlStates() {}, setControlState() {}, getControlState: () => false,
        nearestEntity: () => null, pathfinder: { stop() {}, setGoal() {}, setMovements() {} },
        inventory: { items: () => [{ name: 'bread', count: 3, type: 1 }], slots: {}, emptySlotCount: () => 30, findInventoryItem: () => null },
    });
    const started = [];
    const agent = {
        name: 'Bot', bot, shut_up: true, prompter: { profile: {}, getInitModes: () => null }, isIdle: () => true,
        clearBotLogs() {}, requestInterrupt() {}, handleMessage() {}, openChat() {},
        actions: { currentActionLabel: '', runAction(label) { started.push(label); return Promise.resolve({ message: '', interrupted: false }); } },
    };
    initModes(agent);
    bot.modes.loadJson(Object.fromEntries(Object.keys(bot.modes.getJson()).map(name => [name, name === 'self_preservation'])));
    assert.equal(typeof ask(bot, MEAL_TIME), 'function');
    await bot.modes.update();
    assert.deepEqual(started, []);
    mobs.length = 0;
    await bot.modes.update();
    assert.deepEqual(started, ['mode:self_preservation']);
});
