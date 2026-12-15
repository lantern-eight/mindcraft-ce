// SPDX-License-Identifier: CC0-1.0
// World memory takes what it uses of the modules round it as links, handed in when it is installed. Without
// them it still records, recalls and keeps places; with them it uses each one it was given.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { fixtureWorld, stubBot, NO_BUDGETS } from '../helpers/fixture_world.js';
import { initModes } from '../../src/agent/modes.js';
import { getCommand } from '../../src/agent/commands/index.js';
import { MemoryBank } from '../../src/agent/memory_bank.js';
import { installWorldMemory, NO_LINKS } from '../../src/agent/memory/install.js';
import { memoryLinks } from '../../src/agent/library/memory_links.js';
import { withAction } from '../../src/agent/action_context.js';
import { guardBot } from '../../src/agent/neighbor/enforce.js';
import { createProtector } from '../../src/agent/neighbor/protect.js';
import { recorderOf, storeOf } from '../../src/agent/memory/handle.js';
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

const install = (agent, links) => installWorldMemory(agent, {
    config: { world_memory: true, host: 'localhost', port: 1 }, links,
    memoryDir: tempDir('memory-links-'), perceptionOptions: { ...NO_BUDGETS },
});

test('with no links, memory records and recalls, names no field owner, and hands travel no guide', () => {
    const agent = plainAgent({ pathfinder: true });
    const handle = install(agent);
    try {
        recorderOf(agent).tick({ budgetMs: Infinity });
        assert.equal(storeOf(agent).cells.read(3, 1, 3), 'chest');
        assert.match(getCommand('!recall').perform(agent, 'chest'), /^REMEMBERED chest/);
        assert.ok(handle.navigator, 'the navigator is there for !goToPlace');
        for (const [name, way] of Object.entries(NO_LINKS)) assert.equal(handle.links[name], way, `${name} does without`);
        assert.deepEqual(handle.asker(), {}, 'who told is not recorded');
        storeOf(agent).things.setField(1, 4, 1, 'wheat', { count: 12, ripe: 5, min: { x: 6, y: 1, z: 6 }, max: { x: 8, y: 1, z: 8 } });
        assert.match(getCommand('!recall').perform(agent, 'wheat'), /- wheat x12 \(5 ripe when last seen\) near/, 'no owner named');
    } finally { agent.bot.emit('end'); }
});

test('memory uses each link it is handed, and does without the ones left out', () => {
    const agent = plainAgent({ pathfinder: true });
    const guides = [];
    const watched = [];
    const links = {
        fieldOwnerOf: (bot, field) => (bot === agent.bot && field.min.x === 6 ? "Alex's field" : null),
        chestOwnerOf: (bot, thing) => (bot === agent.bot && thing.name === 'chest' ? 'unclaimed' : null),
        watchRequests: who => { watched.push(who); return { behind: () => ({ asked: true, by: 'Alex' }) }; },
        useTravelGuide: guide => guides.push(guide),
        priceAt: null,
    };
    const handle = install(agent, links);
    try {
        assert.equal(guides.length, 1, 'travel is handed the guide once the navigator is made');
        assert.equal(typeof guides[0], 'function');
        assert.deepEqual(watched, [agent], 'the watcher is started for this agent');
        assert.deepEqual(handle.asker(), { asked: true, by: 'Alex' });
        assert.equal(handle.links.priceAt, NO_LINKS.priceAt, 'a link given as null is done without');
        assert.equal(handle.links.ownerOf, NO_LINKS.ownerOf, 'a link left out is done without');
        storeOf(agent).things.setField(1, 4, 1, 'wheat', { count: 12, ripe: 5, min: { x: 6, y: 1, z: 6 }, max: { x: 8, y: 1, z: 8 } });
        assert.match(getCommand('!recall').perform(agent, 'wheat'), /- wheat x12 \(5 ripe when last seen, Alex's field\) near/);
        storeOf(agent).things.see({ x: 3, y: 1, z: 3 }, 'chest');
        assert.match(getCommand('!recall').perform(agent, 'chest'), /- at 3, 1, 3: [^\n]*; unclaimed/);
    } finally { agent.bot.emit('end'); }
});

test('a block the bot places is kept for whoever asked when the link says so, and placed without it', () => {
    const agent = plainAgent();
    const handle = install(agent, {
        placementKind: (bot, block) => (bot === agent.bot && block.position.x === 5 ? 'kept' : 'temporary'),
        watchRequests: () => ({ behind: () => ({ asked: true, by: 'Alex' }) }),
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
        assert.equal(without.tagOf(5, 1, 0), 'placed', 'without the link, as before');
    } finally { plain.bot.emit('end'); }
});

test('a kept block is for whoever plainly asked for the action as it started, not whoever chats while it runs', () => {
    const agent = plainAgent();
    let now = { asked: true, by: 'Alice' };
    const handle = install(agent, {
        placementKind: () => 'kept',
        watchRequests: () => ({ behind: () => ({ asked: true, by: 'Bob' }), soleAsker: () => now }),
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

test('a bot without the pathfinder gets no navigator, and travel no guide', () => {
    const agent = plainAgent();
    const guides = [];
    const handle = install(agent, { useTravelGuide: guide => guides.push(guide) });
    try {
        assert.equal(handle.navigator, null);
        assert.deepEqual(guides, []);
    } finally { agent.bot.emit('end'); }
});

test('this fork hands memory every link there is', () => {
    assert.deepEqual(Object.keys(memoryLinks).sort(), Object.keys(NO_LINKS).sort());
    for (const [name, way] of Object.entries(memoryLinks)) assert.equal(typeof way, 'function', name);
});

test('this fork keeps what the bot builds only while good-neighbor rules are on', () => {
    const agent = plainAgent();
    const wall = { name: 'oak_planks', position: { x: 5, y: 1, z: 0 } };
    const action = { id: 1, bot: agent.bot, signal: new AbortController().signal, cleanups: new Set() };
    withAction(action, () => assert.equal(memoryLinks.placementKind(agent.bot, wall), 'temporary', 'rules off: nothing is kept'));
    const unguard = guardBot(agent.bot, createProtector({ read: () => null }));
    try {
        withAction(action, () => assert.equal(memoryLinks.placementKind(agent.bot, wall), 'kept', 'rules on'));
    } finally { unguard(); }
});
