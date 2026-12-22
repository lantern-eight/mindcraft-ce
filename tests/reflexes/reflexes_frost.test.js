// SPDX-License-Identifier: CC0-1.0
// The freezing reflex: which leather piece goes on and when, what the model is told when there is none, and
// the mode's round on a stand-in bot (the piece put on as an action, and what it replaced put back).
import test from 'node:test';
import assert from 'node:assert/strict';
import convoManager from '../../src/agent/conversation.js';
import minecraftData from 'minecraft-data';
import { leatherToWear, freezeWarning, createFrost, TELL_AT, MODE_NAME } from '../../src/agent/reflexes/frost.js';
import { GAME_VERSION } from '../helpers/game_version.js';

test('freezing with no leather on, a carried leather piece goes on: an empty slot first, else boots or a helmet', () => {
    const bag = ['cobblestone', 'leather_chestplate', 'leather_helmet'];
    assert.equal(leatherToWear({ frost: 0, effect: false, worn: {}, carried: bag }), null, 'not freezing');
    assert.deepEqual(leatherToWear({ frost: 0.1, effect: false, worn: {}, carried: bag }), { item: 'leather_helmet', slot: 'head', replaces: null });
    assert.deepEqual(leatherToWear({ frost: 0, effect: true, worn: {}, carried: bag }), { item: 'leather_helmet', slot: 'head', replaces: null },
        'the effect alone: the frost starts next tick');
    assert.deepEqual(leatherToWear({ frost: 0.5, effect: true, worn: { head: 'iron_helmet' }, carried: bag }),
        { item: 'leather_chestplate', slot: 'torso', replaces: null }, 'the empty slot before the helmet worn');
    assert.deepEqual(leatherToWear({ frost: 0.5, effect: true, worn: { head: 'iron_helmet', torso: 'iron_chestplate' }, carried: bag }),
        { item: 'leather_helmet', slot: 'head', replaces: 'iron_helmet' }, 'every slot taken: the helmet before the chestplate');
    assert.equal(leatherToWear({ frost: 1, effect: true, worn: { feet: 'leather_boots' }, carried: bag }), null, 'one piece on is enough');
    assert.equal(leatherToWear({ frost: 1, effect: true, worn: {}, carried: ['cobblestone', 'leather'] }), null, 'none carried');
});

test('half frozen with no leather on, the model is told what freezes it, what it costs and what stops it', () => {
    assert.equal(freezeWarning({ frost: TELL_AT - 0.01, effect: true, inSnow: false }), null, 'a brush with a frostbite thaws by itself');
    assert.match(freezeWarning({ frost: TELL_AT, effect: true, inSnow: false }), /Freezing effect.*lose health every 2 seconds until it wears off.*leather armor/);
    assert.match(freezeWarning({ frost: 1, effect: false, inSnow: true }), /in powder snow.*until I get out of it.*leather armor/);
    assert.match(freezeWarning({ frost: 1, effect: false, inSnow: false }), /^I am freezing: /);
    assert.equal(freezeWarning({ frost: 1, effect: true, inSnow: false, worn: { legs: 'leather_leggings' } }), null);
});

// A bot with a bag and four armor slots, whose equip moves an item to its slot and what was there to the bag.
function frozenBot({ carried = [], worn = {} } = {}) {
    const registry = minecraftData(GAME_VERSION);
    const frozenKey = registry.entitiesByName.player.metadataKeys.indexOf('ticks_frozen');
    const freezing = registry.effectsByName.Freezing.id;
    const slots = {};
    for (const [slot, at] of Object.entries({ head: 5, torso: 6, legs: 7, feet: 8 })) if (worn[slot]) slots[at] = { name: worn[slot] };
    const bag = carried.map(name => ({ name }));
    const bot = {
        registry, game: { gameMode: 'survival' }, entity: { position: { x: 0.5, y: 64, z: 0.5 }, metadata: {}, effects: {} },
        inventory: { slots, items: () => bag },
        blockAt: () => ({ name: 'air', boundingBox: 'empty' }),
        modes: { behavior_log: '', flushBehaviorLog() { const log = this.behavior_log; this.behavior_log = ''; return log; } },
        emitted: [], emit(name, event) { this.emitted.push(event); },
        async equip(item, where) {
            const at = { head: 5, torso: 6, legs: 7, feet: 8 }[where];
            bag.splice(bag.indexOf(item), 1);
            if (slots[at]) bag.push(slots[at]);
            slots[at] = item;
        },
        freeze(ticks, effect = true) { this.entity.metadata[frozenKey] = ticks; if (effect) this.entity.effects[freezing] = { id: freezing }; else delete this.entity.effects[freezing]; },
    };
    const told = [], toldBy = [], ran = [];
    let idle = true;
    const agent = {
        bot, shut_up: true, isIdle: () => idle, self_prompter: { isActive: () => false }, last_sender: null,
        handleMessage: (role, text) => { told.push(text); toldBy.push(role); },
        actions: { currentActionLabel: '', async runAction(label, fn) { ran.push(label); await fn(); return {}; } },
    };
    return { bot, agent, told, toldBy, ran, slots, bag, busy: label => { idle = !label; agent.actions.currentActionLabel = label ?? ''; } };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 5));

test('in a conversation where the other bot has yet to speak, the model is told by the system', async t => {
    t.mock.method(convoManager, 'inConversation', () => true);
    const frost = createFrost({ now: () => 0 });
    const { bot, agent, told, toldBy, busy } = frozenBot({ carried: ['leather_boots'], worn: { feet: 'iron_boots' } });
    frost.round(agent);
    busy('action:collectBlocks');
    bot.freeze(3);
    frost.round(agent);
    await settle();
    assert.equal(told.length, 1);
    assert.deepEqual(toldBy, ['system']);
});

test('the mode puts a carried leather piece on as the freeze starts, tells the model why, and puts back what it replaced once thawed', async () => {
    let t = 0;
    const frost = createFrost({ now: () => t });
    const { bot, agent, told, ran, slots, bag, busy } = frozenBot({ carried: ['leather_boots', 'bread'], worn: { feet: 'iron_boots', head: 'iron_helmet', torso: 'iron_chestplate', legs: 'iron_leggings' } });
    frost.round(agent);
    assert.deepEqual(ran, [], 'not freezing: nothing');
    busy('action:collectBlocks');
    bot.freeze(3);
    frost.round(agent);
    await settle();
    assert.deepEqual(ran, [`mode:${MODE_NAME}`]);
    assert.equal(slots[8].name, 'leather_boots');
    assert.ok(bag.some(item => item.name === 'iron_boots'), 'the iron boots are in the bag');
    assert.match(told[0], /interrupted by freezing_safety: I was freezing and put on my leather boots/);
    // Still under the effect, thawed by the leather: nothing more, and the iron boots stay off.
    busy(null);
    bot.freeze(0);
    for (let i = 0; i < 5; i++) { t += 2000; frost.round(agent); await settle(); }
    assert.equal(ran.length, 1);
    assert.equal(slots[8].name, 'leather_boots', 'the leather stays on while the effect lasts');
    // The effect over and the bot thawed for a while, with nothing going on: the iron boots go back on.
    bot.freeze(0, false);
    t += 1000; frost.round(agent); await settle();
    assert.equal(slots[8].name, 'leather_boots', 'not at once');
    t += 6000; frost.round(agent); await settle();
    assert.equal(slots[8].name, 'iron_boots');
    assert.ok(bag.some(item => item.name === 'leather_boots'));
    assert.equal(told.length, 1, 'putting them back interrupts nothing, so there is nothing to tell');
});

test('a swap back that fails or is cut short is tried again, until what the leather replaced is on', async () => {
    let t = 0;
    const frost = createFrost({ now: () => t });
    const { bot, agent, ran, slots } = frozenBot({ carried: ['leather_boots'], worn: { feet: 'iron_boots' } });
    bot.freeze(3);
    frost.round(agent); await settle();
    assert.equal(slots[8].name, 'leather_boots');
    bot.freeze(0, false);
    const { equip } = bot, { runAction } = agent.actions;
    // The click is refused.
    bot.equip = async () => { throw new Error('no answer to the click'); };
    t += 6000; frost.round(agent); await settle();
    assert.equal(ran.length, 2);
    assert.equal(slots[8].name, 'leather_boots');
    t += 1000; frost.round(agent); await settle();
    assert.equal(ran.length, 2, 'not again at once');
    // The call comes back, and the piece is not on.
    bot.equip = async () => {};
    t += 3000; frost.round(agent); await settle();
    assert.equal(ran.length, 3);
    t += 1000; frost.round(agent); await settle();
    assert.equal(ran.length, 3, 'not taken for on, and not again at once');
    // The action is stopped before it gets to it.
    bot.equip = equip;
    agent.actions.runAction = async label => { ran.push(label); return { interrupted: true }; };
    t += 3000; frost.round(agent); await settle();
    assert.equal(ran.length, 4);
    assert.equal(slots[8].name, 'leather_boots');
    agent.actions.runAction = runAction;
    t += 3000; frost.round(agent); await settle();
    assert.equal(slots[8].name, 'iron_boots');
    for (let i = 0; i < 5; i++) { t += 4000; frost.round(agent); await settle(); }
    assert.equal(ran.length, 5, 'once it is on, that is all');
});

test('what the leather replaced is forgotten once the leather is off, or the piece is gone from the bag', async () => {
    let t = 0;
    const frost = createFrost({ now: () => t });
    const { bot, agent, ran, slots, bag } = frozenBot({ carried: ['leather_boots'], worn: { feet: 'iron_boots' } });
    bot.freeze(3);
    frost.round(agent); await settle();
    bot.freeze(0, false);
    const iron = bag.splice(0, bag.length);
    t += 6000; frost.round(agent); await settle();
    bag.push(...iron);
    t += 6000; frost.round(agent); await settle();
    assert.equal(ran.length, 1);
    assert.equal(slots[8].name, 'leather_boots');
});

test('the mode tells the model once a freeze when there is no leather, and again at the next freeze', async () => {
    let t = 0;
    const frost = createFrost({ now: () => t });
    const { bot, agent, ran } = frozenBot({ carried: ['bread'] });
    bot.freeze(40);
    frost.round(agent);
    assert.equal(bot.modes.behavior_log, '', 'not yet half frozen');
    bot.freeze(80);
    frost.round(agent);
    assert.match(bot.modes.behavior_log, /I am freezing \(the Freezing effect\)/);
    bot.modes.flushBehaviorLog();
    t += 300; bot.freeze(140); frost.round(agent);
    assert.equal(bot.modes.behavior_log, '', 'once a freeze');
    assert.deepEqual(ran, [], 'nothing is interrupted for it');
    // Thawed for a while, then freezing again.
    bot.freeze(0, false);
    t += 6000; frost.round(agent);
    bot.freeze(100, false);
    t += 300; frost.round(agent);
    assert.match(bot.modes.behavior_log, /^I am freezing: /);
});

test('the mode does nothing in creative, and nothing while it is switched off', async () => {
    const frost = createFrost();
    const { bot, agent, ran } = frozenBot({ carried: ['leather_boots'] });
    bot.freeze(140);
    bot.game.gameMode = 'creative';
    frost.round(agent); await settle();
    bot.game.gameMode = 'survival';
    frost.mode.on = false;
    frost.round(agent); await settle();
    assert.deepEqual(ran, []);
});
