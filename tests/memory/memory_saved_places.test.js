// SPDX-License-Identifier: CC0-1.0
// Where saved places are kept is one question, `SAVED_PLACES` (src/agent/points.js): everything of the agent's that
// saves or looks up a place asks it, and with no answer the agent's own bank does as it always did.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import Vec3 from 'vec3';
import { Agent } from '../../src/agent/agent.js';
import { AgentSystem } from '../../src/agent/agents/system.js';
import { History } from '../../src/agent/history.js';
import { MemoryBank } from '../../src/agent/memory_bank.js';
import { getCommand } from '../../src/agent/commands/index.js';
import { LAST_SEEN } from '../../src/agent/library/points.js';
import { SAVED_PLACES, savedPlacesOf } from '../../src/agent/points.js';
import { answer } from '../helpers/slots.js';
import { tempDir } from '../helpers/temp_dir.js';

// The history makes the agent's folder under bots/ when it is made, whatever file it saves to.
after(() => rmSync('./bots/Placer', { recursive: true, force: true }));

/** An agent far enough made to save places, look them up, die, and write its save file in a folder of its own. */
function makeAgent() {
    const agent = new Agent();
    const bot = Object.assign(new EventEmitter(), {
        output: '', entity: { position: new Vec3(1, 64, -3) }, game: { dimension: 'overworld' }, worldIdentity: 'w',
        clearControlStates() {}, pathfinder: { stop() {} }, modes: { unPauseAll() {} },
    });
    Object.assign(agent, {
        name: 'Placer', bot, memory_bank: new MemoryBank(), prompter: { use_brain: true, profile: {} }, handleMessage: async () => {},
        actions: { cancelResume() {}, stop: async () => {}, runAction: async (_label, fn) => { await fn(); return { message: bot.output }; } },
    });
    agent.history = new History(agent);
    agent.history.memory_fp = path.join(tempDir('saved-places-'), 'memory.json');
    agent.agentSystem = new AgentSystem(agent);
    return agent;
}

/** Everything the agent does with a saved place, once each. */
async function useThemAll(t, agent) {
    t.mock.method(console, 'log', () => {});
    await getCommand('!rememberHere').perform(agent, 'home');
    t.mock.method(globalThis, 'setTimeout', () => {});
    agent.startEvents();
    globalThis.setTimeout.mock.restore();
    await agent.bot.listeners('messagestr')[0]('Placer was killed', 'system', { translate: 'death.attack.generic' });
    const listed = await getCommand('!savedPlaces').perform(agent);
    const walk = await getCommand('!goToRememberedPlace').perform(agent, 'nowhere');
    const file = JSON.parse(readFileSync(agent.history.memory_fp, 'utf8'));
    agent.history.load();
    agent.agentSystem.onSpawn();
    return { listed, walk, file };
}

const SAVED = { home: [1, 64, -3], last_death_position: [1, 64, -3] };

test('with no answer, the agent\'s own bank keeps its saved places', async t => {
    const agent = makeAgent();
    assert.equal(savedPlacesOf(agent), agent.memory_bank);
    const { listed, walk, file } = await useThemAll(t, agent);
    assert.equal(listed, 'Saved place names: home, last_death_position');
    assert.match(walk, /No location named "nowhere" saved\.\s*$/);
    answer(agent, LAST_SEEN, what => (what.place === 'nowhere' ? 'The nearest places you know: "home" near 1, 64, -3.' : null));
    agent.bot.output = '';
    assert.match(await getCommand('!goToRememberedPlace').perform(agent, 'nowhere'), /No location named "nowhere" saved\. The nearest places you know: "home" near 1, 64, -3\./);
    assert.deepEqual(file.saved_places, SAVED);
    assert.deepEqual(file.agent_system.locations, SAVED);
    assert.deepEqual(agent.memory_bank.getJson(), SAVED);
});

test('with an answer, every saved place goes there and is asked for there', async t => {
    const agent = makeAgent();
    const places = new MemoryBank(), calls = [];
    const asked = Object.fromEntries(['rememberPlace', 'recallPlace', 'getJson', 'loadJson', 'getKeys']
        .map(name => [name, (...args) => { calls.push([name, args[0]]); return places[name](...args); }]));
    answer(agent, SAVED_PLACES, asked);
    const { listed, file } = await useThemAll(t, agent);
    assert.equal(listed, 'Saved place names: home, last_death_position');
    assert.deepEqual(file.saved_places, SAVED);
    assert.deepEqual(file.agent_system.locations, SAVED);
    const of = name => calls.filter(call => call[0] === name).map(call => call[1]);
    assert.deepEqual(of('rememberPlace'), ['home', 'last_death_position']);
    assert.deepEqual(of('recallPlace'), ['nowhere']);
    assert.deepEqual(of('loadJson'), [SAVED, SAVED], 'the history\'s file, and the agent system\'s part of it at the spawn');
    assert.deepEqual(agent.memory_bank.getJson(), {}, 'nothing went round the answer');
    answer(agent, SAVED_PLACES, null);
    assert.equal(savedPlacesOf(agent), agent.memory_bank, 'the answer taken back, the agent\'s own bank is asked again');
});

test('no code reads the agent\'s bank past the slot', () => {
    // Where the bank is made, where the slot falls back to it, and where memory puts it under its own places.
    const known = ['src/agent/agent.js', 'src/agent/memory/install.js', 'src/agent/points.js'];
    const readers = readdirSync('src', { recursive: true }).filter(file => file.endsWith('.js')).map(file => path.posix.join('src', file.split(path.sep).join('/')))
        .filter(file => /\.memory_bank\b/.test(readFileSync(file, 'utf8'))).sort();
    assert.deepEqual(readers, known, 'ask with savedPlacesOf(agent) (src/agent/points.js)');
    assert.equal(readFileSync('src/agent/agent.js', 'utf8').match(/\.memory_bank\b/g).length, 1, 'agent.js only makes it');
});
