// SPDX-License-Identifier: CC0-1.0
// Each agent has its own modes, and Mindcraft-CE's combat decision keeps what it knows between rounds per agent:
// two agents in one process neither rank each other's modes nor share a plan or a hit's timing. And a mode is
// found by its own name only, never by a name every object has.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import minecraftData from 'minecraft-data';
import { initModes, registerMode } from '../src/agent/modes.js';
import { combat } from '../src/agent/combat.js';

const SWORD = { name: 'iron_sword', type: 1, count: 1 };

// A bot at work, with a zombie two blocks off: the hit in passing is the one thing CE's combat does for it.
function busyAgent(name) {
    const zombie = { id: 5, name: 'zombie', type: 'hostile', position: new Vec3(2, 64, 0), height: 1.95 };
    const bot = new EventEmitter();
    Object.assign(bot, {
        username: name, health: 20, food: 20, output: '', interrupt_code: false,
        registry: minecraftData('1.21.6'),
        entity: { id: 0, position: new Vec3(0, 64, 0), yaw: 0, pitch: 0, onGround: true },
        game: { dimension: 'minecraft:overworld', gameMode: 'survival' },
        entities: { 5: zombie }, players: {},
        heldItem: SWORD,
        inventory: { items: () => [SWORD], slots: {} },
        blockAt: position => ({ name: 'air', position, boundingBox: 'empty' }),
        pathfinder: { isBuilding: () => false, setMovements() {}, stop() {}, setGoal() {} },
        nearestEntity: match => (match(zombie) ? zombie : null),
        hits: [],
        equip(item) { this.heldItem = item; return Promise.resolve(); },
        attack(entity) { this.hits.push(entity.name); },
        clearControlStates() {}, setControlState() {}, getControlState() { return false; },
    });
    const agent = {
        name, bot, shut_up: true,
        prompter: { profile: {}, getInitModes: () => null },
        self_prompter: { isActive: () => false },
        isIdle: () => false,
        actions: { currentActionLabel: 'action:collectBlocks' },
    };
    initModes(agent);
    for (const mode of Object.keys(bot.modes.getJson())) bot.modes.setOn(mode, mode === 'self_defense');
    return agent;
}

test('two agents keep their own combat timing: one agent\'s round does not reset the other\'s', async () => {
    const first = busyAgent('First'), second = busyAgent('Second');
    await combat.decide(first);
    await combat.decide(second);
    assert.deepEqual(first.bot.hits, ['zombie']);
    assert.deepEqual(second.bot.hits, ['zombie'], 'the second agent hits for itself');
    // The next round of the first agent's modes, a moment later: a hit is not due yet for it, whatever the
    // second agent did in between.
    first.bot.modes.round++;
    await combat.decide(first);
    assert.deepEqual(first.bot.hits, ['zombie'], 'no second hit within the weapon\'s recharge');
});

test('a command waiting on a module\'s mode holds back what ranks below it in that agent\'s own list', async () => {
    const agent = busyAgent('Ranked'), other = busyAgent('Other');
    const ran = [];
    const testMode = name => ({ name, description: name, interrupts: ['all'], on: true, update() { ran.push(name); } });
    registerMode(agent.bot.modes, testMode('upper'), { after: 'self_preservation' });
    registerMode(agent.bot.modes, testMode('lower'));
    agent.bot.modes.setOn('self_defense', false);
    agent.isIdle = () => true;
    agent.actions.waitingOn = 'lower';
    await agent.bot.modes.update();
    assert.deepEqual(ran, ['upper'], 'the mode above the one waited on runs, the one waited on does not');
    agent.actions.waitingOn = 'upper';
    ran.length = 0;
    await agent.bot.modes.update();
    assert.deepEqual(ran, [], 'nothing at or below the one waited on runs');
    assert.equal(other.bot.modes.exists('upper'), false, 'the other agent\'s list is its own');
});

test('a mode is found by its own name only', () => {
    const agent = busyAgent('Named');
    const modes = agent.bot.modes;
    assert.equal(modes.exists('constructor'), false);
    assert.equal(modes.exists('__proto__'), false);
    assert.throws(() => modes.setOn('__proto__', true), /Unknown mode/);
    assert.throws(() => modes.setOn('not_a_real_mode', true), /Unknown mode/);
    assert.equal(modes.isPaused('not_a_real_mode'), false);
    modes.loadJson(JSON.parse('{"__proto__": {"polluted": true}}'));
    assert.equal({}.polluted, undefined);
    modes.loadJson(null);
    assert.equal(modes.isOn('self_defense'), true, 'a load of nothing changes nothing');
});
