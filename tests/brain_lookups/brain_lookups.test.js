// SPDX-License-Identifier: CC0-1.0
// The Brain looks things up itself: the agent's own questions, offered to it as tools.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentSystem } from '../../src/agent/agents/system.js';
import { brainToolsOf } from '../../src/agent/agents/brain.js';
import { defineModule, runTogether } from '../../src/agent/framework/index.js';
import { COMMANDS } from '../../src/agent/commands/points.js';
import { brainLookups, LOOKUPS_PER_TURN } from '../../src/agent/brain_lookups/install.js';
import { setSettings } from '../../src/agent/settings.js';

const call = (name, args = {}) => ({ id: `${name}-${Math.random()}`, name, arguments: args });
const questions = defineModule({ name: 'questions', setup(ctx) {
    ctx.register(COMMANDS, { name: '!recall', description: 'Ask what you remember.', params: { what: { type: 'string', description: 'What.' } }, perform: (agent, what) => `${agent.name} remembers ${what} to the west` });
    ctx.register(COMMANDS, { name: '!places', description: 'List places.', perform: () => 'home' });
    ctx.register(COMMANDS, { name: '!dance', description: 'Dance.', perform: () => 'danced' }, { action: true });
} });

function setup(replies = [], agentGiven = {}) {
    setSettings({ agent_max_steps: 50, max_messages: 100, blocked_actions: [] });
    const said = [];
    const agent = { name: 'Andy', blocked_actions: [], bot: { inventory: { items: () => [] } }, actions: { stop: () => Promise.resolve() },
        history: { add: () => Promise.resolve(), save: () => Promise.resolve() }, routeResponse: (_to, text) => { said.push(text); return Promise.resolve(); },
        prompter: { use_brain: true, profile: { use_rp_agent: false }, handleRequest: () => Promise.resolve(['', [replies.shift() ?? call('wait')]]) }, ...agentGiven };
    agent.agentSystem = new AgentSystem(agent);
    runTogether([questions, brainLookups], agent, { config: { brain_lookups: true } });
    return { agent, system: agent.agentSystem, names: brainToolsOf(agent).map(tool => tool.function.name) };
}
const results = system => system.brain.message_history.filter(turn => turn.role === 'tool').map(turn => turn.content);

test('questions the agent can answer are the Brain\'s tools too; what acts in the world is not', () => {
    const { names } = setup();
    assert.ok(names.includes('recall') && names.includes('places'));
    assert.ok(!names.includes('dance'));
});

test('a question that is blocked for the agent is not offered', () => {
    assert.ok(!setup([], { blocked_actions: ['!recall'] }).names.includes('recall'));
});

test('what is blocked while the bot plays is no longer offered, and is again once it may be used', () => {
    const { agent } = setup();
    const offered = () => brainToolsOf(agent).some(tool => tool.function.name === 'recall');
    agent.blocked_actions = ['!recall'];
    assert.equal(offered(), false);
    agent.blocked_actions = [];
    assert.equal(offered(), true);
});

test('the Brain asks, reads the answer and goes on', async () => {
    const { system } = setup([call('recall', { what: 'iron_ore' })]);
    await system.handleMessage('Player', 'Get iron');
    assert.equal(results(system)[0], 'Andy remembers iron_ore to the west');
});

test('it is told to decide once it has looked up enough for one turn', async () => {
    const { system } = setup(Array.from({ length: 20 }, () => call('places')));
    await system.handleMessage('Player', 'Hm');
    const all = results(system);
    assert.equal(all.filter(text => text === 'home').length, LOOKUPS_PER_TURN);
    assert.match(all[LOOKUPS_PER_TURN], /decide/i);
    assert.ok(all.length <= LOOKUPS_PER_TURN + 4, `${all.length} answers`);
});
