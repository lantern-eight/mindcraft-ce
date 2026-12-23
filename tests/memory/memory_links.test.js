// SPDX-License-Identifier: CC0-1.0
// World memory asks what it uses of the modules round it at slots of its own (memory/points.js). With nobody
// answering it still records, recalls and keeps places; with an answer it uses it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { fixtureWorld, stubBot, NO_BUDGETS } from '../helpers/fixture_world.js';
import { initModes } from '../../src/agent/modes.js';
import { getCommand } from '../../src/agent/commands/index.js';
import { MemoryBank } from '../../src/agent/memory_bank.js';
import { savedPlacesOf } from '../../src/agent/points.js';
import { installWorldMemory } from '../../src/agent/memory/install.js';
import { CHEST_OWNERS, FIELD_OWNERS, PLACEMENT_KIND } from '../../src/agent/memory/points.js';
import { installGoodNeighbor } from '../../src/agent/neighbor/install.js';
import { answer } from '../helpers/slots.js';
import { withAction } from '../../src/agent/action_context.js';
import { recorderOf, storeOf } from '../../src/agent/memory/handle.js';
import { ask, kernelOf } from '../../src/agent/framework/index.js';
import { ROUTE_MEMORY, TRAVEL_GUIDE } from '../../src/agent/library/points.js';
import { ASKER } from '../../src/agent/turn/points.js';
import { askerOf } from '../../src/agent/turn/asker.js';
import { tempDir } from '../helpers/temp_dir.js';

/** An agent on a small stone floor with a chest and a wheat field in view, ready for memory to be installed. */
function plainAgent({ pathfinder = false } = {}) {
    const w = fixtureWorld({ min: [-16, -4, -16], max: [16, 16, 16] });
    w.fill('stone', [-16, 0, -16], [16, 0, 16]);
    w.set('chest', 3, 1, 3);
    const bot = stubBot(w);
    bot._client = new EventEmitter();
    bot.game = { gameMode: 'survival', dimension: 'overworld', minY: -64, height: 384 };
    bot.worldIdentity = 'links';
    bot.entity.onGround = true;
    if (pathfinder) bot.pathfinder = {};
    const agent = {
        name: 'Linked', bot, task: null, openChat: () => {}, memory_bank: new MemoryBank(),
        prompter: { profile: {}, getInitModes: () => ({}) },
        actions: { runAction: () => Promise.resolve({ success: true, text: 'done', message: 'done' }) },
    };
    initModes(agent);
    return agent;
}

/**
 * Sets world memory up on an agent, with stand-ins for what the modules round it would answer.
 * @param {object} agent
 * @param {object} [given]
 * @param {Array<[object, Function]>} [given.answers] - a slot of memory's and the answer to give it
 */
const install = (agent, { answers = [] } = {}) => {
    for (const [slot, way] of answers) answer(agent, slot, way);
    return installWorldMemory(agent, {
        config: { world_memory: true, host: 'localhost', port: 1 },
        memoryDir: tempDir('memory-links-'), perceptionOptions: { ...NO_BUDGETS },
    });
};

test('with nobody answering, memory records and recalls, and names no field owner', () => {
    const agent = plainAgent({ pathfinder: true });
    const handle = install(agent);
    try {
        recorderOf(agent).tick({ budgetMs: Infinity });
        assert.equal(storeOf(agent).cells.read(3, 1, 3), 'chest');
        assert.match(getCommand('!recall', agent).perform(agent, 'chest'), /^REMEMBERED chest/);
        assert.ok(handle.navigator, 'the navigator is there for !goToPlace');
        assert.deepEqual(askerOf(agent).behind(), { asked: null, by: null }, 'nobody is being answered');
        storeOf(agent).things.setField(1, 4, 1, 'wheat', { count: 12, ripe: 5, min: { x: 6, y: 1, z: 6 }, max: { x: 8, y: 1, z: 8 } });
        assert.match(getCommand('!recall', agent).perform(agent, 'wheat'), /- wheat x12 \(5 ripe when last seen\) near/, 'no owner named');
    } finally { agent.bot.emit('end'); }
});

test('memory uses each answer it gets, and does without the ones nobody gives', () => {
    const agent = plainAgent({ pathfinder: true });
    install(agent, { answers: [[FIELD_OWNERS, field => (field.min.x === 6 ? "Alex's field" : null)], [CHEST_OWNERS, thing => (thing.name === 'chest' ? 'unclaimed' : null)]] });
    try {
        assert.equal(typeof ask(agent, TRAVEL_GUIDE), 'function', 'travel has memory\'s guide to ask');
        storeOf(agent).things.setField(1, 4, 1, 'wheat', { count: 12, ripe: 5, min: { x: 6, y: 1, z: 6 }, max: { x: 8, y: 1, z: 8 } });
        assert.match(getCommand('!recall', agent).perform(agent, 'wheat'), /- wheat x12 \(5 ripe when last seen, Alex's field\) near/);
        storeOf(agent).things.see({ x: 3, y: 1, z: 3 }, 'chest');
        assert.match(getCommand('!recall', agent).perform(agent, 'chest'), /- at 3, 1, 3: [^\n]*; unclaimed/);
    } finally { agent.bot.emit('end'); }
});

test('a block the bot places is kept for whoever asked when the rules say so, and placed with no rules', () => {
    const agent = plainAgent();
    const handle = install(agent, {
        answers: [[PLACEMENT_KIND, block => (block.position.x === 5 ? 'kept' : 'temporary')],
            [ASKER, { behind: () => ({ asked: true, by: 'Alex' }), soleAsker: () => ({ asked: true, by: 'Alex' }) }]],
    });
    try {
        const place = (x, name) => { agent.bot.emit('blockPlaced', null, { name, position: { x, y: 1, z: 0 } }); };
        agent.bot.emit('action_start', { action: 'action:build', id: 1 });
        withAction({ id: 1, bot: agent.bot }, () => { place(5, 'oak_planks'); place(6, 'cobblestone'); });
        assert.equal(handle.tagOf(5, 1, 0), 'kept');
        assert.equal(handle.ownerOf(5, 1, 0), 'Alex');
        assert.equal(handle.tagOf(6, 1, 0), 'placed');
    } finally { agent.bot.emit('end'); }

    const plain = plainAgent();
    const without = install(plain);
    try {
        plain.bot.emit('blockPlaced', null, { name: 'oak_planks', position: { x: 5, y: 1, z: 0 } });
        assert.equal(without.tagOf(5, 1, 0), 'placed', 'with no rules, as before');
    } finally { plain.bot.emit('end'); }
});

test('a kept block is for whoever plainly asked for the action as it started, not whoever chats while it runs', () => {
    const agent = plainAgent();
    let now = { asked: true, by: 'Alice' };
    const handle = install(agent, {
        answers: [[PLACEMENT_KIND, () => 'kept'], [ASKER, { behind: () => ({ asked: true, by: 'Bob' }), soleAsker: () => now }]],
    });
    const place = (id, x) => withAction({ id, bot: agent.bot }, () => agent.bot.emit('blockPlaced', null, { name: 'oak_planks', position: { x, y: 1, z: 0 } }));
    try {
        agent.bot.emit('action_start', { action: 'action:newAction', id: 1 });
        place(1, 5);
        now = { asked: null, by: null }; // Bob says "nice" while Alice's wall goes up
        place(1, 6);
        assert.equal(handle.ownerOf(5, 1, 0), 'Alice');
        assert.equal(handle.ownerOf(6, 1, 0), 'Alice', 'still Alice\'s: the action is hers');
        agent.bot.emit('action_complete', { id: 1 });
        // An action started with two players in the picture is nobody's but the bot's.
        agent.bot.emit('action_start', { action: 'action:newAction', id: 2 });
        place(2, 7);
        assert.equal(handle.tagOf(7, 1, 0), 'kept');
        assert.equal(handle.ownerOf(7, 1, 0), null);
        // A mode's action, and a block placed outside any action, are the bot's own whoever is asking.
        now = { asked: true, by: 'Alice' };
        agent.bot.emit('action_start', { action: 'mode:torch_placing', id: 3 });
        place(3, 8);
        agent.bot.emit('blockPlaced', null, { name: 'oak_planks', position: { x: 9, y: 1, z: 0 } });
        assert.equal(handle.ownerOf(8, 1, 0), null);
        assert.equal(handle.ownerOf(9, 1, 0), null);
    } finally { agent.bot.emit('end'); }
});

test('a bot without the pathfinder gets no navigator, and travel\'s guide finds nothing', async () => {
    const agent = plainAgent();
    const handle = install(agent);
    try {
        assert.equal(handle.navigator, null);
        assert.equal(await ask(agent, TRAVEL_GUIDE)(agent.bot, { x: 40, y: 1, z: 0 }, () => {}), null);
    } finally { agent.bot.emit('end'); }
});

test('what the bot builds is kept only while good-neighbor rules are on', () => {
    const agent = plainAgent();
    const wall = { name: 'oak_planks', position: { x: 5, y: 1, z: 0 } };
    const action = { id: 1, bot: agent.bot, signal: new AbortController().signal, cleanups: new Set() };
    withAction(action, () => assert.equal(ask(agent, PLACEMENT_KIND)(wall), 'temporary', 'rules off: nothing is kept'));
    const rules = installGoodNeighbor(agent, { config: { fair_play: 'off', good_neighbor: { protect_builds: true } } });
    try {
        withAction(action, () => assert.equal(ask(agent, PLACEMENT_KIND)(wall), 'kept', 'rules on'));
    } finally { rules.stop(); }
    assert.equal(ask(agent, PLACEMENT_KIND)(wall), 'temporary', 'and off again');
});

test('taken off the agent, memory closes its world and gives the agent back its own place bank', () => {
    const agent = plainAgent();
    const bank = agent.memory_bank;
    const handle = install(agent);
    assert.notEqual(savedPlacesOf(agent), bank, 'saved places live in world memory');
    assert.equal(agent.memory_bank, bank, 'and the agent keeps its own bank');
    assert.ok(ask(agent, ROUTE_MEMORY) && agent.worldMemory);
    let stopped = 0;
    const stop = handle.perception.stop;
    handle.perception.stop = () => { stopped++; stop(); };
    kernelOf(agent).remove('world_memory');
    assert.equal(stopped, 1, 'the world open was closed by the kernel');
    assert.equal(savedPlacesOf(agent), bank);
    assert.equal(ask(agent, ROUTE_MEMORY), null);
    assert.equal(agent.worldMemory, undefined);
});
