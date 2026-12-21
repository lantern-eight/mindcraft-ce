// SPDX-License-Identifier: CC0-1.0
// With the threat reflexes on, Mindcraft-CE's combat plans (combat.js) are made for aggression alone: getting
// away from a mob and defending where the bot stands are the reflexes' (COMBAT_TAKEN). The fork's fight is the
// mode named self_defense, and CE's self_preservation comes before the mob reflex in the mode list, so a CE
// retreat taken there would leave the mob reflex nothing to do.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import minecraftData from 'minecraft-data';
import { initModes } from '../../src/agent/modes.js';
import { COMBAT_TAKEN } from '../../src/agent/tick/points.js';
import { answer } from '../helpers/slots.js';

function botWith(entities) {
    const bot = new EventEmitter();
    const list = Object.values(entities);
    Object.assign(bot, {
        username: 'Bot', health: 6, food: 20, output: '', interrupt_code: false,
        registry: minecraftData('1.21.6'),
        entity: { position: new Vec3(0, 64, 0), yaw: 0, pitch: 0, onGround: true },
        game: { dimension: 'minecraft:overworld', gameMode: 'survival' },
        entities, players: {},
        inventory: { items: () => [], slots: {}, emptySlotCount: () => 36, findInventoryItem: () => null },
        blockAt: position => ({ name: 'air', position, boundingBox: 'empty' }),
        pathfinder: {
            goal: null, setMovements() {}, stop() {}, setGoal() { bot.interrupt_code = true; },
            getPathFromTo: function* () { yield { result: { status: 'success', path: [] } }; },
        },
        clearControlStates() {}, setControlState() {}, getControlState() { return false; },
        nearestEntity: match => list.find(entity => match(entity)) ?? null,
    });
    return bot;
}

function agentFor(bot, { reflexes }) {
    const started = [];
    const agent = {
        name: 'Bot', bot, shut_up: true, last_sender: null,
        prompter: { profile: {}, getInitModes: () => null },
        self_prompter: { isActive: () => false, stopLoop() {}, handleUserPromptedCmd() {} },
        clearBotLogs() { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt() { bot.interrupt_code = true; },
        isIdle: () => true, handleMessage() {}, openChat() {},
        actions: {
            currentActionLabel: '', resume_func: null,
            runAction: (label, action) => { started.push(label); return action().then(() => ({ message: '', interrupted: false })); },
        },
    };
    // the threat reflexes' answer, as their setup gives it
    if (reflexes) answer(agent, COMBAT_TAKEN, { defend: true, flee: true, creepers: true });
    initModes(agent);
    bot.modes.loadJson(Object.fromEntries(Object.keys(bot.modes.getJson()).map(name => [name, false])));
    bot.modes.setOn('self_preservation', true);
    bot.modes.setOn('self_defense', true);
    return { agent, started };
}

const creeperBeside = () => ({ 1: { id: 1, name: 'creeper', type: 'hostile', position: new Vec3(2, 64, 0) } });

test('without the threat reflexes, CE gets away from a creeper by itself', async t => {
    t.mock.method(console, 'log', () => {});
    const bot = botWith(creeperBeside());
    const { started } = agentFor(bot, { reflexes: false });
    await bot.modes.update();
    assert.deepEqual(started, ['mode:self_preservation']);
    await new Promise(resolve => setTimeout(resolve, 520));
});

test('with the threat reflexes on, CE plans no retreat and no defence: those are the reflexes\'', async t => {
    t.mock.method(console, 'log', () => {});
    const bot = botWith(creeperBeside());
    const { started } = agentFor(bot, { reflexes: true });
    await bot.modes.update();
    assert.deepEqual(started, []);
    assert.doesNotMatch(bot.modes.behavior_log, /creeper/i);
});
