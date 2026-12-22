// SPDX-License-Identifier: CC0-1.0
// Turning at a player's speed: a look moves the facing a step each game tick, the newest look wins, the
// enderman guard judges every step, and "instant" is mineflayer's own way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import { paceLooks, stepToward, angleBetween, keysToward, CONTROLLER_DEGREES_PER_SECOND } from '../../src/agent/fairplay/turn_speed.js';
import { tiltWalkingLook, WALKING_PITCH } from '../../src/agent/fairplay/walking_gaze.js';
import { guardGaze, stares } from '../../src/agent/reflexes/gaze.js';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { attach } from '../helpers/attach.js';

const DEG = Math.PI / 180;

// A bot whose look sets its facing, as mineflayer's does, and a clock of game ticks run by the test. With
// `paced` false its looks are not paced yet: the test gives the bot more first (game ticks, keys), then paces it.
function turner({ speed = CONTROLLER_DEGREES_PER_SECOND, entities = {}, paced = true } = {}) {
    const steps = [];
    const bot = {
        entity: { position: new Vec3(0, 64, 0), eyeHeight: 1.62, yaw: 0, pitch: 0 },
        entities, nearestEntity: () => null,
        look: async (yaw, pitch) => { bot.entity.yaw = yaw; bot.entity.pitch = pitch; steps.push([yaw, pitch]); },
    };
    const waiting = [];
    const tick = () => { const next = waiting.splice(0); for (const resolve of next) resolve(); return new Promise(r => setImmediate(r)); };
    let current = speed;
    if (paced) attach(bot, ctx => paceLooks(ctx, { getSpeed: () => current, wait: () => new Promise(resolve => waiting.push(resolve)) }));
    return { bot, steps, tick, setSpeed: value => { current = value; } };
}

test('the shorter way round, and a step that goes straight toward the facing asked for', () => {
    assert.ok(Math.abs(angleBetween(170 * DEG, -170 * DEG) - 20 * DEG) < 1e-9, 'across the back, not the long way');
    const s = stepToward(0, 0, 90 * DEG, 0, 9 * DEG);
    assert.ok(Math.abs(s.yaw - 9 * DEG) < 1e-9 && !s.there);
    assert.ok(stepToward(0, 0, 5 * DEG, 0, 9 * DEG).there, 'within a step: there');
});

test('a half turn at controller speed takes about a second, a step each game tick', async () => {
    const { bot, steps, tick } = turner();
    let done = false;
    const turned = bot.look(Math.PI, 0).then(() => { done = true; });
    await new Promise(r => setImmediate(r));
    assert.equal(steps.length, 1, 'the first step at once');
    assert.ok(Math.abs(Math.abs(bot.entity.yaw) - 9 * DEG) < 1e-9, '9 degrees in a tick, 180 a second');
    let ticks = 0;
    while (!done && ticks < 40) { await tick(); ticks++; }
    await turned;
    assert.ok(ticks >= 19 && ticks <= 20, `${ticks} ticks after the first step: 20 steps of 9 degrees, a second`);
    assert.ok(Math.abs(angleBetween(bot.entity.yaw, Math.PI)) < 1e-9);
});

test('the newest look wins: an older turn stops where it is, the new one carries on from there', async () => {
    const { bot, tick } = turner();
    const first = bot.look(Math.PI / 2, 0);
    await new Promise(r => setImmediate(r));
    await tick();
    const turnedBy = Math.abs(angleBetween(0, bot.entity.yaw));
    const second = bot.look(-Math.PI / 2, 0);
    await new Promise(r => setImmediate(r));
    await tick();
    await first; // ended by the newer look, at its next tick
    assert.ok(turnedBy > 0 && turnedBy < Math.PI / 2, 'the first turn was part way');
    for (let i = 0; i < 40; i++) await tick();
    await second;
    assert.ok(Math.abs(angleBetween(bot.entity.yaw, -Math.PI / 2)) < 1e-9);
});

test('a turn ends where the server sets the facing (a teleport): it does not swing the bot back toward the old look', async () => {
    const { bot, tick } = turner();
    let done = false;
    const turning = bot.look(Math.PI, 0).then(() => { done = true; });
    await new Promise(r => setImmediate(r));
    await tick();
    // The server turns the bot east as it moves it, as mineflayer applies a teleport: straight onto the facing.
    bot.entity.yaw = -Math.PI / 2;
    for (let i = 0; i < 5 && !done; i++) await tick();
    await turning;
    assert.equal(bot.entity.yaw, -Math.PI / 2, 'the facing the server set stands');
    // A look asked for after the teleport turns as ever, from there.
    const after = bot.look(-Math.PI / 2 + 0.3, 0);
    for (let i = 0; i < 10; i++) await tick();
    await after;
    assert.ok(Math.abs(angleBetween(bot.entity.yaw, -Math.PI / 2 + 0.3)) < 1e-9);
});

test('"instant" turns as mineflayer does: one look, at once', async () => {
    const { bot, steps } = turner({ speed: 'instant' });
    await bot.look(Math.PI, 0.2);
    assert.deepEqual(steps, [[Math.PI, 0.2]]);
});

test('every step goes through the gaze guard, put on before or after: a sweep never passes over an enderman\'s eyes', async () => {
    // An enderman to the west, level with the bot's eye line: a turn from north round to south passes it.
    const enderman = { id: 3, name: 'enderman', type: 'hostile', position: new Vec3(-10, 63.07, 0), height: 2.9 };
    for (const guardFirst of [true, false]) {
        const steps = [];
        const bot = {
            entity: { position: new Vec3(0, 64, 0), eyeHeight: 1.62, yaw: 0, pitch: 0 },
            entities: { 3: enderman }, nearestEntity: () => null,
            look: async (yaw, pitch) => { bot.entity.yaw = yaw; bot.entity.pitch = pitch; steps.push([yaw, pitch]); },
        };
        if (guardFirst) attach(bot, guardGaze);
        attach(bot, ctx => paceLooks(ctx, { getSpeed: () => CONTROLLER_DEGREES_PER_SECOND, wait: () => Promise.resolve() }));
        if (!guardFirst) attach(bot, guardGaze);
        await bot.look(Math.PI, 0); // round through west to south, level
        const eye = { x: 0, y: 65.62, z: 0 }, eyes = [{ x: -10, y: 65.62, z: 0 }];
        assert.ok(steps.length > 10, `${steps.length} steps`);
        assert.ok(steps.every(([yaw, pitch]) => !stares(eye, yaw, pitch, eyes)), `a step stared (${guardFirst ? 'guard first' : 'guard last'})`);
    }
});

test('a walk\'s level look heads for the walking gaze\'s pitch, though its steps are sent forced', async () => {
    const steps = [];
    const bot = {
        entity: { position: new Vec3(0, 64, 0), eyeHeight: 1.62, yaw: 0, pitch: 0 },
        pathfinder: { isMoving: () => true },
        look: async (yaw, pitch) => { bot.entity.yaw = yaw; bot.entity.pitch = pitch; steps.push([yaw, pitch]); },
    };
    attach(bot, ctx => tiltWalkingLook(ctx, { getScreen: () => ({}) }));
    attach(bot, ctx => paceLooks(ctx, { getSpeed: () => CONTROLLER_DEGREES_PER_SECOND, wait: () => Promise.resolve() }));
    await bot.look(0.5, 0);
    assert.ok(Math.abs(bot.entity.pitch - WALKING_PITCH) < 1e-9, `${bot.entity.pitch}`);
});

test('building a pillar, the bot looks down before it jumps, as a player does, and jumps once it does', async () => {
    const { bot } = turner({ paced: false });
    const events = new EventEmitter();
    bot.on = events.on.bind(events);
    bot.off = events.off.bind(events);
    const plain = async (yaw, pitch) => { bot.entity.yaw = yaw; bot.entity.pitch = pitch; };
    bot.look = plain;
    const waiting = [];
    attach(bot, ctx => paceLooks(ctx, { getSpeed: () => CONTROLLER_DEGREES_PER_SECOND, wait: () => new Promise(resolve => waiting.push(resolve)) }));
    const gameTick = () => { const next = waiting.splice(0); for (const resolve of next) resolve(); return new Promise(r => setImmediate(r)); };
    bot.entity.onGround = true;
    bot.entity.pitch = 60 * DEG; // looking up, at the block it just dug overhead
    bot.controlState = { jump: false };
    // As mineflayer's: asking for the jump queues one as well.
    bot.setControlState = (state, on) => { bot.controlState[state] = on; if (state === 'jump' && on) bot.jumpQueued = true; };
    bot.pathfinder = { isBuilding: () => true };

    // The pathfinder asks for the jump each tick; the hold takes it back while the head turns down.
    let ticks = 0;
    for (; ticks < 40; ticks++) {
        bot.setControlState('jump', true);
        events.emit('physicsTick');
        if (bot.controlState.jump) break;
        assert.equal(bot.jumpQueued, false, 'no jump left queued either');
        await gameTick();
    }
    assert.ok(bot.entity.pitch <= -65 * DEG, `it jumped looking down (pitch ${(bot.entity.pitch / DEG).toFixed(0)})`);
    assert.ok(ticks >= 12 && ticks <= 30, `after turning down for ${ticks} ticks, from looking up`);

    // Not building, or already looking down, or at instant turns: the jump is left alone.
    bot.entity.pitch = 0;
    bot.pathfinder = { isBuilding: () => false };
    bot.setControlState('jump', true);
    events.emit('physicsTick');
    assert.equal(bot.controlState.jump, true, 'an ordinary jump up a step');
});

test('a turn made hanging on a ladder with no key held holds sneak through it, and lets go at its end or to climb', async () => {
    const { bot, tick } = turner({ paced: false });
    bot.controlState = {};
    const timeline = [];
    bot.setControlState = (state, on) => { bot.controlState[state] = on; timeline.push(`${state} ${on ? 'on' : 'off'}`); };
    bot.getControlState = state => Boolean(bot.controlState[state]);
    let feetIn = 'ladder';
    bot.blockAt = () => ({ name: feetIn });
    bot.entity.onGround = false;
    const waiting = [];
    attach(bot, ctx => paceLooks(ctx, { getSpeed: () => CONTROLLER_DEGREES_PER_SECOND, wait: () => new Promise(resolve => waiting.push(resolve)) }));
    const gameTick = () => { const next = waiting.splice(0); for (const resolve of next) resolve(); return new Promise(r => setImmediate(r)); };
    const turnUp = async () => {
        bot.entity.pitch = 0;
        const turned = bot.look(bot.entity.yaw, Math.PI / 2 - 0.01);
        await new Promise(r => setImmediate(r));
        return { turned }; // not the promise itself, which an async function's caller would wait out
    };

    // Up to a hatch overhead, from a level look: half a second, holding on.
    let { turned } = await turnUp();
    assert.equal(bot.controlState.sneak, true, 'sneak held as the turn starts');
    for (let i = 0; i < 20 && waiting.length; i++) await gameTick();
    await turned;
    assert.deepEqual(timeline, ['sneak on', 'sneak off'], 'and let go once it is there');

    // Climbing on mid-turn: forward is asked for, and sneak let go at once.
    timeline.length = 0;
    ({ turned } = await turnUp());
    await gameTick();
    bot.setControlState('forward', true);
    assert.equal(bot.controlState.sneak, false, 'let go to climb');
    for (let i = 0; i < 20 && waiting.length; i++) await gameTick();
    await turned;
    assert.deepEqual(timeline, ['sneak on', 'sneak off', 'forward on']);
    bot.setControlState('forward', false);

    // Not on a ladder (standing, or on scaffolding, where sneaking goes down), or a key held: no sneak.
    for (const [where, onGround, key] of [['ladder', true, null], ['scaffolding', false, null], ['ladder', false, 'forward']]) {
        timeline.length = 0;
        feetIn = where; bot.entity.onGround = onGround;
        if (key) bot.setControlState(key, true);
        ({ turned } = await turnUp());
        for (let i = 0; i < 20 && waiting.length; i++) await gameTick();
        await turned;
        assert.ok(!timeline.includes('sneak on'), `${where}, ${onGround ? 'standing' : 'hanging'}${key ? `, ${key} held` : ''}: no sneak (${timeline.join(', ')})`);
        if (key) bot.setControlState(key, false);
    }
});

test('the keys for a heading: ahead is forward, a quarter turn left is left, behind is back, between is both', () => {
    const on = keys => Object.entries(keys).filter(([, v]) => v).map(([k]) => k).sort().join('+');
    assert.equal(on(keysToward(0)), 'forward');
    assert.equal(on(keysToward(10 * DEG)), 'forward', 'nearly ahead: forward alone');
    assert.equal(on(keysToward(45 * DEG)), 'forward+left', 'greater yaw is to the left');
    assert.equal(on(keysToward(90 * DEG)), 'left');
    assert.equal(on(keysToward(-90 * DEG)), 'right');
    assert.equal(on(keysToward(180 * DEG)), 'back');
    assert.equal(on(keysToward(-135 * DEG)), 'back+right');
});

test('walking while the head turns, the bot goes the way the walk heads, with the keys, not the way it faces', async () => {
    const { bot } = turner({ paced: false });
    const events = new EventEmitter();
    bot.on = events.on.bind(events);
    bot.off = events.off.bind(events);
    bot.look = async (yaw, pitch) => { bot.entity.yaw = yaw; bot.entity.pitch = pitch; };
    bot.controlState = {};
    bot.setControlState = (state, on) => { bot.controlState[state] = on; };
    const waiting = [];
    attach(bot, ctx => paceLooks(ctx, { getSpeed: () => CONTROLLER_DEGREES_PER_SECOND, wait: () => new Promise(resolve => waiting.push(resolve)) }));
    const gameTick = () => { const next = waiting.splice(0); for (const resolve of next) resolve(); return new Promise(r => setImmediate(r)); };
    const pressed = () => ['forward', 'back', 'left', 'right', 'sprint'].filter(k => bot.controlState[k]).join('+');

    // The walk turns a quarter left (greater yaw) and asks for forward and sprint, every tick, as the pathfinder does.
    const walkTick = async () => {
        void bot.look(Math.PI / 2, 0);
        bot.setControlState('forward', true);
        bot.setControlState('sprint', true);
        events.emit('physicsTick');
        const keys = pressed();
        await gameTick();
        return keys;
    };
    const first = await walkTick();
    assert.equal(first, 'left', 'at first, facing ahead, it walks left: no forward, so no sprint either');
    const seen = [first];
    for (let i = 0; i < 12; i++) seen.push(await walkTick());
    assert.ok(seen.includes('forward+left+sprint'), `then forward and left as it turns: ${seen.join(', ')}`);
    assert.equal(seen.at(-1), 'forward+sprint', 'and forward alone, sprinting, once it faces the way it goes');

    // Stopped (forward let go), the keys are what was asked for.
    bot.setControlState('forward', false);
    events.emit('physicsTick');
    assert.equal(pressed(), 'sprint', 'nothing it did not ask for is left held');
});

test('a jump the walk asks for while the facing is off its heading waits, standing, until the bot faces the way it jumps', async () => {
    const { bot } = turner({ paced: false });
    const events = new EventEmitter();
    bot.on = events.on.bind(events);
    bot.off = events.off.bind(events);
    bot.look = async (yaw, pitch) => { bot.entity.yaw = yaw; bot.entity.pitch = pitch; };
    bot.controlState = {};
    bot.setControlState = (state, on) => { bot.controlState[state] = on; if (state === 'jump' && on) bot.jumpQueued = true; };
    bot.entity.onGround = true;
    const waiting = [];
    attach(bot, ctx => paceLooks(ctx, { getSpeed: () => CONTROLLER_DEGREES_PER_SECOND, wait: () => new Promise(resolve => waiting.push(resolve)) }));
    const gameTick = () => { const next = waiting.splice(0); for (const resolve of next) resolve(); return new Promise(r => setImmediate(r)); };
    const pressed = () => ['forward', 'back', 'left', 'right', 'sprint', 'jump'].filter(k => bot.controlState[k]).join('+');

    // The walk turns a quarter left and asks for a sprinting jump, every tick, as the pathfinder does.
    const walkTick = async () => {
        void bot.look(Math.PI / 2, 0);
        bot.setControlState('forward', true);
        bot.setControlState('sprint', true);
        bot.setControlState('jump', true);
        events.emit('physicsTick');
        const keys = pressed(), queued = bot.jumpQueued;
        await gameTick();
        return { keys, queued };
    };
    const seen = [];
    for (let i = 0; i < 13; i++) seen.push(await walkTick());
    const jumpedAt = seen.findIndex(tick => tick.keys.includes('jump'));
    assert.ok(jumpedAt >= 5, `the jump waits for the turn: ${seen.map(tick => tick.keys || '-').join(', ')}`);
    for (const tick of seen.slice(0, jumpedAt)) {
        assert.equal(tick.keys, '', 'until then it stands: no key held');
        assert.equal(tick.queued, false, 'and no jump is queued');
    }
    assert.equal(seen[jumpedAt].keys, 'forward+sprint+jump', 'then it jumps as asked, facing the way it goes');
    assert.ok(Math.abs(angleBetween(bot.entity.yaw, Math.PI / 2)) < 23 * DEG);

    // In the air the keys steer as on any other tick: there is no jump to wait for.
    bot.entity.yaw = 0;
    bot.entity.onGround = false;
    assert.equal((await walkTick()).keys, 'left+jump', 'in the air it is steered by the keys');
    // A swimming bot's jump key keeps it up, and is left alone.
    bot.entity.yaw = 0;
    bot.entity.onGround = true;
    bot.entity.isInWater = true;
    assert.equal((await walkTick()).keys, 'left+jump', 'in water the jump key is left held');
});

test('a walk dropped while its jump waits for the turn leaves no jump behind', async () => {
    const { bot } = turner({ paced: false });
    const events = new EventEmitter();
    bot.on = events.on.bind(events);
    bot.off = events.off.bind(events);
    bot.look = async (yaw, pitch) => { bot.entity.yaw = yaw; bot.entity.pitch = pitch; };
    // As mineflayer's keys are on both editions: pressing jump queues one, and letting go does not take it back.
    bot.controlState = { forward: false, back: false, left: false, right: false, jump: false, sprint: false, sneak: false };
    bot.setControlState = (state, on) => { const was = bot.controlState[state]; bot.controlState[state] = on; if (state === 'jump' && on && !was) bot.jumpQueued = true; };
    bot.entity.onGround = true;
    const waiting = [];
    attach(bot, ctx => paceLooks(ctx, { getSpeed: () => CONTROLLER_DEGREES_PER_SECOND, wait: () => new Promise(resolve => waiting.push(resolve)) }));
    const gameTick = () => { const next = waiting.splice(0); for (const resolve of next) resolve(); return new Promise(r => setImmediate(r)); };
    const pressed = () => Object.keys(bot.controlState).filter(k => bot.controlState[k]).join('+');

    // The walk turns a quarter left and asks for a sprinting jump: on the ground, the jump waits for the turn.
    for (let i = 0; i < 2; i++) {
        void bot.look(Math.PI / 2, 0);
        bot.setControlState('forward', true);
        bot.setControlState('sprint', true);
        bot.setControlState('jump', true);
        events.emit('physicsTick');
        await gameTick();
    }
    assert.equal(pressed(), '', 'the jump waits: no key held');
    assert.equal(bot.jumpQueued, false);
    // The pathfinder drops its path and lets go of every key, one at a time, as mineflayer's clearControlStates
    // does. The jump that waited belonged to the walk: put back as the forward key goes, it was queued, and the
    // bot, stopped at the lip of a block, jumped with no key held and drifted off it.
    for (const control of Object.keys(bot.controlState)) bot.setControlState(control, false);
    assert.equal(pressed(), '', 'every key is let go');
    assert.equal(bot.jumpQueued, false, 'and no jump is left queued');
});

// A bot in the real player physics on a world of a few blocks, walked a tick at a time the way the game does:
// the walk (as the pathfinder) asks for its look and keys, the pacer steers them, then the physics moves the bot.
function landedBot({ floor, x, speed }) {
    const require = createRequire(import.meta.url);
    const registry = require('minecraft-data')('1.21.11');
    const Chunk = require('prismarine-chunk')(registry);
    const World = require('prismarine-world')(registry);
    const { Physics, PlayerState } = require('prismarine-physics');
    const world = new World(null).sync;
    const chunk = new Chunk({ minY: -64, worldHeight: 384 });
    for (const [bx, bz, by = 69] of floor) chunk.setBlockStateId(new Vec3(bx, by, bz), registry.blocksByName.grass_block.defaultState);
    world.setColumn(0, 0, chunk);
    const events = new EventEmitter();
    const bot = {
        registry, version: '1.21.11', majorVersion: '1.21', supportFeature: registry.supportFeature, world,
        game: { minY: -64, height: 384, gameMode: 'survival', dimension: 'overworld' },
        food: 20, entities: {}, jumpTicks: 0, jumpQueued: false, fireworkRocketDuration: 0, heldItem: null,
        inventory: { slots: new Array(46).fill(null) },
        // Just landed, facing east (the way it came), with the speed the landing left it.
        entity: { position: new Vec3(x, 70, 5.5), velocity: new Vec3(speed, -0.0784, 0), yaw: -Math.PI / 2, pitch: 0,
            height: 1.8, width: 0.6, eyeHeight: 1.62, onGround: true, isInWater: false, isInLava: false, isInWeb: false,
            isCollidedHorizontally: false, isCollidedVertically: true, elytraFlying: false, effects: {}, attributes: {} },
        controlState: { forward: false, back: false, left: false, right: false, jump: false, sprint: false, sneak: false },
        blockAt: pos => world.getBlock(pos.floored()),
        look: async (yaw, pitch) => { bot.entity.yaw = yaw; bot.entity.pitch = pitch; },
        on: events.on.bind(events), off: events.off.bind(events),
    };
    bot.setControlState = (control, on) => { const was = bot.controlState[control]; bot.controlState[control] = on; if (control === 'jump' && on && !was) bot.jumpQueued = true; };
    bot.getControlState = control => bot.controlState[control];
    const physics = Physics(registry, world);
    const waiting = [];
    const pacer = attach(bot, ctx => paceLooks(ctx, { getSpeed: () => CONTROLLER_DEGREES_PER_SECOND, wait: () => new Promise(resolve => waiting.push(resolve)) }));
    const pressed = () => Object.keys(bot.controlState).filter(k => bot.controlState[k]).join('+');
    // The walk's next move is a sprinting jump a quarter turn to the left of the way the bot faces.
    const heading = bot.entity.yaw + Math.PI / 2;
    // `dropped`: the pathfinder has dropped its path and asks for nothing, as while it plans another.
    const walkTick = async ({ dropped = false } = {}) => {
        if (!dropped) {
            void bot.look(heading, 0);
            bot.setControlState('forward', true);
            bot.setControlState('sprint', true);
            bot.setControlState('jump', true);
        }
        events.emit('physicsTick');
        const keys = pressed();
        const state = new PlayerState(bot, { ...bot.controlState });
        if (bot.jumpQueued) state.control.jump = true;
        bot.jumpQueued = false;
        physics.simulatePlayer(state, world).apply(bot);
        const next = waiting.splice(0);
        for (const resolve of next) resolve();
        await new Promise(r => setImmediate(r));
        return keys;
    };
    return { bot, walkTick, pacer };
}

test('a bot that lands from a sprint on the lip of a block and waits to face its jump stays on the block', async () => {
    // The landing a Bedrock bot died of: 0.12 of its box on the last block before a cliff, 0.09 of a block a
    // tick of speed left, and a jump as its next move that it does not face yet. With every key up it slid
    // 0.17 more, which is off the block.
    const { bot, walkTick } = landedBot({ floor: [[4, 5], [5, 5]], x: 6.18, speed: 0.09 });
    const seen = [];
    for (let i = 0; i < 12 && !seen.at(-1)?.includes('jump'); i++) {
        seen.push(await walkTick());
        if (!seen.at(-1).includes('jump')) assert.equal(bot.entity.position.y, 70, `tick ${i + 1}: still on the block (x ${bot.entity.position.x.toFixed(2)}; keys ${seen.join(', ')})`);
    }
    const jumpedAt = seen.findIndex(keys => keys.includes('jump'));
    assert.ok(jumpedAt >= 5, `the jump waited for the turn: ${seen.join(', ')}`);
    assert.equal(seen[0], 'sneak', 'sliding, it holds sneak, as a player stopping at an edge does, and no other key');
    for (const keys of seen.slice(0, jumpedAt)) assert.ok(keys === 'sneak' || keys === '', `no key but sneak through the wait: ${seen.join(', ')}`);
    assert.equal(seen[jumpedAt], 'forward+jump+sprint', 'and it jumps as asked');
});

test('a bot whose walk is dropped as it lands from a sprint on the lip of a block stays on the block', async () => {
    // Another Bedrock death at the same cliff, with no jump in it: the pathfinder dropped its path to plan
    // another as the bot landed, 0.11 of its box on the last block and 0.13 of a block a tick of speed left.
    // Every key was let go, and it slid off.
    const { bot, walkTick } = landedBot({ floor: [[4, 5], [5, 5]], x: 6.19, speed: 0.13 });
    bot.clearControlStates = () => { for (const control of Object.keys(bot.controlState)) bot.setControlState(control, false); };
    bot.clearControlStates();
    const seen = [];
    for (let i = 0; i < 12; i++) {
        seen.push(await walkTick({ dropped: true }));
        assert.equal(bot.entity.position.y, 70, `tick ${i + 1}: still on the block (x ${bot.entity.position.x.toFixed(2)}; keys ${seen.join(', ')})`);
    }
    assert.equal(seen[0], 'sneak', 'sliding with no key held, it holds sneak');
    assert.equal(seen.at(-1), '', 'and lets go once it stands');
    // The walk taken up again: the key it presses is the only one held.
    bot.setControlState('back', true);
    assert.equal(await walkTick({ dropped: true }), 'back');
});

test('the pacer stopped in the middle of a slide lets go of the sneak it held, and keeps one that was asked for', async () => {
    const at = { floor: [[4, 5], [5, 5]], x: 6.19, speed: 0.13 };
    const { bot, walkTick, pacer } = landedBot(at);
    assert.equal(await walkTick({ dropped: true }), 'sneak');
    pacer.stop();
    assert.equal(bot.controlState.sneak, false);
    const asking = landedBot(at);
    await asking.walkTick({ dropped: true });
    asking.bot.setControlState('sneak', true);
    asking.pacer.stop();
    assert.equal(asking.bot.controlState.sneak, true, 'asked for meanwhile: still held');
});

test('a slide that ends over a step down that does no harm is no edge: no sneak', async () => {
    // The same landing with ground three blocks under the lip: a hillside, where the bot may slide down a step.
    const { walkTick } = landedBot({ floor: [[4, 5], [5, 5], [6, 5, 66], [7, 5, 66]], x: 6.19, speed: 0.13 });
    const seen = [];
    for (let i = 0; i < 6; i++) seen.push(await walkTick({ dropped: true }));
    assert.deepEqual(seen, ['', '', '', '', '', ''], 'no key held');
});

test('a jump that waits for the turn on open ground holds no key: the sneak is for an edge', async () => {
    const floor = [];
    for (let bx = 2; bx <= 9; bx++) for (let bz = 3; bz <= 8; bz++) floor.push([bx, bz]);
    const { bot, walkTick } = landedBot({ floor, x: 6.18, speed: 0.09 });
    const seen = [];
    for (let i = 0; i < 12 && !seen.at(-1)?.includes('jump'); i++) seen.push(await walkTick());
    const jumpedAt = seen.findIndex(keys => keys.includes('jump'));
    assert.ok(jumpedAt >= 5, `the jump waited for the turn: ${seen.join(', ')}`);
    for (const keys of seen.slice(0, jumpedAt)) assert.equal(keys, '', 'standing, no key held');
    assert.ok(bot.entity.position.x > 6.3, `and it slid as a body does (x ${bot.entity.position.x.toFixed(2)})`);
});

test('a jump asked for with a heading held outright (a reflex backing away) is taken at once', async () => {
    const { bot } = turner({ paced: false });
    const events = new EventEmitter();
    bot.on = events.on.bind(events);
    bot.off = events.off.bind(events);
    bot.look = async (yaw, pitch) => { bot.entity.yaw = yaw; bot.entity.pitch = pitch; };
    bot.controlState = {};
    bot.setControlState = (state, on) => { bot.controlState[state] = on; };
    bot.entity.onGround = true;
    const pacer = attach(bot, ctx => paceLooks(ctx, { getSpeed: () => CONTROLLER_DEGREES_PER_SECOND, wait: () => new Promise(() => {}) }));
    pacer.walkToward(Math.PI);
    bot.setControlState('forward', true);
    bot.setControlState('jump', true);
    events.emit('physicsTick');
    assert.equal(bot.controlState.back, true);
    assert.equal(bot.controlState.jump, true, 'backing away, it jumps when asked');
});

test('a heading asked for outright (a reflex backing away as it turns) is walked on the keys until let go', async () => {
    const { bot } = turner({ paced: false });
    const events = new EventEmitter();
    bot.on = events.on.bind(events);
    bot.off = events.off.bind(events);
    bot.look = async (yaw, pitch) => { bot.entity.yaw = yaw; bot.entity.pitch = pitch; };
    bot.controlState = {};
    bot.setControlState = (state, on) => { bot.controlState[state] = on; };
    const pacer = attach(bot, ctx => paceLooks(ctx, { getSpeed: () => CONTROLLER_DEGREES_PER_SECOND, wait: () => new Promise(() => {}) }));
    const pressed = () => ['forward', 'back', 'left', 'right', 'sprint'].filter(k => bot.controlState[k]).join('+');
    // Facing a creeper to the north (yaw 0), the way out is south (yaw pi).
    pacer.walkToward(Math.PI);
    bot.setControlState('forward', true);
    bot.setControlState('sprint', true);
    await new Promise(r => setTimeout(r, 200)); // longer than a pathfinder heading stays fresh
    events.emit('physicsTick');
    assert.equal(pressed(), 'back', 'it backs away, no sprint going backwards');
    pacer.walkToward(null);
    events.emit('physicsTick');
    assert.equal(pressed(), 'forward+sprint', 'let go, the keys are what was asked for');
});

test('a move key asked for between ticks while the walk is steered is steered at once: never forward and back together', async () => {
    const { bot } = turner({ paced: false });
    const events = new EventEmitter();
    bot.on = events.on.bind(events);
    bot.off = events.off.bind(events);
    bot.look = async (yaw, pitch) => { bot.entity.yaw = yaw; bot.entity.pitch = pitch; };
    bot.controlState = {};
    bot.setControlState = (state, on) => { bot.controlState[state] = on; };
    const pacer = attach(bot, ctx => paceLooks(ctx, { getSpeed: () => CONTROLLER_DEGREES_PER_SECOND, wait: () => new Promise(() => {}) }));
    pacer.walkToward(Math.PI); // behind
    bot.setControlState('forward', true);
    events.emit('physicsTick');
    assert.equal(bot.controlState.back, true);
    bot.setControlState('forward', true); // a reflex presses it again on its own clock
    assert.equal(bot.controlState.forward, false, 'steered at once, not left held with back');
    assert.equal(bot.controlState.back, true);
});
