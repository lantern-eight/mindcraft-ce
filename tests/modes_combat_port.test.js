import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { Vec3 } from 'vec3';
import minecraftData from 'minecraft-data';
import { initModes } from '../src/agent/modes.js';
import { combat, TRAVEL } from '../src/agent/combat.js';

function baseBot(overrides = {}) {
    const bot = new EventEmitter();
    Object.assign(bot, {
        username: 'Bot', health: 20, food: 20, output: '', interrupt_code: false,
        registry: minecraftData('1.21.6'),
        entity: { position: new Vec3(0, 64, 0), yaw: 0, pitch: 0, onGround: true },
        game: { dimension: 'minecraft:overworld', gameMode: 'survival' },
        entities: {}, players: {},
        inventory: { items: () => [], slots: {}, emptySlotCount: () => 36, findInventoryItem: () => null },
        blockAt: position => ({ name: 'air', position, boundingBox: 'empty' }),
        pathfinder: {
            goal: null, setMovements() {}, stop() {}, setGoal() {},
            getPathFromTo: function* () { yield { result: { status: 'success', path: [] } }; },
        },
        clearControlStates() {}, setControlState() {}, getControlState() { return false; },
        nearestEntity() { return null; },
        ...overrides,
    });
    return bot;
}

function baseAgent(bot, { runAction } = {}) {
    const started = [];
    const agent = {
        name: 'Bot', bot, shut_up: true, last_sender: null,
        prompter: { profile: {}, getInitModes: () => null },
        clearBotLogs() { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt() { bot.interrupt_code = true; },
        isIdle: () => true,
        handleMessage() {},
        openChat() {},
        actions: {
            currentActionLabel: '', resume_func: null,
            runAction: runAction ?? ((label, action) => {
                started.push(label);
                return action().then(() => ({ message: '', interrupted: false }));
            }),
        },
    };
    initModes(agent);
    agent.bot.modes.loadJson(Object.fromEntries(Object.keys(agent.bot.modes.getJson()).map(name => [name, false])));
    return { agent, bot, started };
}

// door_closing is good neighbor's mode here (neighbor/install.js); a profile's key switches it when it is there.
test('profile defaults turn aggression off everywhere except survival, with door_closing on', () => {
    const modesOf = name => JSON.parse(readFileSync(new URL(`../profiles/defaults/${name}.json`, import.meta.url))).modes;
    for (const name of ['_default', 'assistant', 'creative', 'god_mode']) {
        assert.equal(modesOf(name).aggression, false, name);
        assert.equal(modesOf(name).door_closing, true, name);
    }
    assert.equal(modesOf('survival').aggression, true);
    assert.equal(modesOf('survival').door_closing, true);
});

test('TRAVEL uses CE action names', () => {
    for (const label of ['action:goToCoordinates', 'action:goToRememberedPlace', 'action:moveAway', 'action:goToSurface'])
        assert.ok(TRAVEL.includes(label), label);
    assert.ok(!TRAVEL.includes('action:goTo'), 'the upstream command rename was skipped');
});

test('combat sends self_preservation to get away from a creeper when self_preservation is on', async t => {
    t.mock.method(console, 'log', () => {});
    const creeper = { id: 1, name: 'creeper', type: 'hostile', position: new Vec3(2, 64, 0) };
    const bot = baseBot({
        entities: { 1: creeper },
        nearestEntity: match => (match(creeper) ? creeper : null),
    });
    const started = [];
    const { agent } = baseAgent(bot, {
        runAction: (label, action) => {
            started.push(label);
            return action().then(() => ({ message: '', interrupted: false }));
        },
    });
    agent.bot.modes.setOn('self_preservation', true);
    agent.bot.modes.setOn('self_defense', true);
    bot.pathfinder.setGoal = () => { bot.interrupt_code = true; };
    await bot.modes.update();
    assert.deepEqual(started, ['mode:self_preservation']);
    assert.match(bot.modes.behavior_log, /creeper/i);
    await new Promise(resolve => setTimeout(resolve, 520));
});

test('self_preservation alone can retreat or flee a creeper with the other combat modes off', async t => {
    t.mock.method(console, 'log', () => {});
    const creeper = { id: 1, name: 'creeper', type: 'hostile', position: new Vec3(2, 64, 0) };
    const bot = baseBot({
        entities: { 1: creeper },
        nearestEntity: match => (match(creeper) ? creeper : null),
    });
    const started = [];
    const { agent } = baseAgent(bot, {
        runAction: (label, action) => {
            started.push(label);
            return action().then(() => ({ message: '', interrupted: false }));
        },
    });
    // Turn every mode off, then enable only self_preservation.
    agent.bot.modes.loadJson(Object.fromEntries(Object.keys(agent.bot.modes.getJson()).map(name => [name, false])));
    agent.bot.modes.setOn('self_preservation', true);
    bot.health = 6;
    bot.pathfinder.setGoal = () => { bot.interrupt_code = true; };
    await bot.modes.update();
    assert.deepEqual(started, ['mode:self_preservation']);
    assert.match(bot.modes.behavior_log, /creeper/i);
    await new Promise(resolve => setTimeout(resolve, 520));
});

test('with nothing to do, a bot standing on brittle ice steps off it; one at work on it is left to its work', async t => {
    t.mock.method(console, 'log', () => {});
    // Brittle ice cracks under whoever stands on it and gives way in under four seconds.
    const floor = name => position => (position.y <= 63
        ? { name: position.x === 0 && position.z === 0 ? name : 'stone', position, boundingBox: 'block' }
        : { name: 'air', position, boundingBox: 'empty' });
    const run = (name, idle) => {
        const started = [];
        const { agent, bot } = baseAgent(baseBot({ blockAt: floor(name) }), {
            runAction: label => { started.push(label); return Promise.resolve({ message: '', interrupted: false }); },
        });
        agent.isIdle = () => idle;
        agent.bot.modes.setOn('self_preservation', true);
        return bot.modes.update().then(() => started);
    };
    assert.deepEqual(await run('brittle_ice', true), ['mode:self_preservation'], 'idle on brittle ice: it moves off');
    assert.deepEqual(await run('brittle_ice', false), [], 'at work on it: not cut in on');
    assert.deepEqual(await run('packed_ice', true), [], 'ice that holds is stood on');
});

test('a throwing mode is caught and later modes still update', async t => {
    const error = t.mock.method(console, 'error', () => {});
    let nearestCalls = 0;
    const bot = baseBot({
        blockAt: () => { throw new Error('mode boom'); },
        nearestEntity: () => { nearestCalls++; return null; },
    });
    const { agent } = baseAgent(bot);
    agent.bot.modes.setOn('self_preservation', true);
    agent.bot.modes.setOn('self_defense', true);
    await bot.modes.update();
    assert.ok(nearestCalls > 0, 'self_defense still updated after self_preservation threw');
    assert.ok(error.mock.calls.some(call => String(call.arguments[0]).includes('Error in mode self_preservation')));
});

test('modes do not start while an action is waiting to take over', async () => {
    let nearestCalls = 0;
    const bot = baseBot({
        nearestEntity: () => { nearestCalls++; return null; },
    });
    const { agent } = baseAgent(bot);
    agent.actions.waitingToStart = true;
    agent.bot.modes.setOn('self_defense', true);
    await bot.modes.update();
    assert.equal(nearestCalls, 0);
    agent.actions.waitingToStart = false;
    await bot.modes.update();
    assert.ok(nearestCalls > 0);
});

// A hurt bot that can't get away takes itself for cornered, and fights. One whose flight something else stopped is not:
// it may well have had somewhere to go, and is to go on getting away.
for (const stopped of [true, false]) {
    test(`a hurt bot whose flight ${stopped ? 'was stopped is not' : 'got it nowhere is'} cornered`, async t => {
        t.mock.method(console, 'log', () => {});
        const zombie = { id: 1, name: 'zombie', type: 'hostile', position: new Vec3(4, 64, 0), height: 1.95 };
        const sword = { name: 'iron_sword', type: 1, count: 1, slot: 36 };
        const bot = baseBot({
            health: 3, entities: { 1: zombie },
            nearestEntity: match => (match(zombie) ? zombie : null),
            inventory: { items: () => [sword], slots: {}, emptySlotCount: () => 35, findInventoryItem: () => null },
            blockAt: position => position.y < 64 ? { name: 'stone', position, boundingBox: 'block' } : { name: 'air', position, boundingBox: 'empty' },
        });
        const { agent } = baseAgent(bot);
        for (const mode of ['self_preservation', 'self_defense']) agent.bot.modes.setOn(mode, true);
        const start = Date.now();
        let late = 0;
        t.mock.method(Date, 'now', () => start + late);
        // The flight ends after one try: stopped by something else, or out of time.
        bot.pathfinder.setGoal = () => { if (stopped) bot.interrupt_code = true; else late = 60000; };
        await bot.modes.update();
        await new Promise(resolve => setTimeout(resolve, 600));
        assert.match(bot.modes.behavior_log, /Too hurt to fight, getting away from the zombie!/);
        // The next look at the same zombie: a cornered bot fights it, and one that was stopped goes on getting away.
        bot.interrupt_code = false;
        const next = await combat.work(agent);
        assert.equal(/Too hurt to fight/.test(next?.message ?? ''), stopped);
    });
}
