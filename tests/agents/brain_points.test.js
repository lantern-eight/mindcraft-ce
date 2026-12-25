// SPDX-License-Identifier: CC0-1.0
// Where modules stand round the Brain: the tools it has (BRAIN_TOOLS), and what they say of a death (AFTER_DEATH).
import test from 'node:test';
import assert from 'node:assert/strict';
import { defineModule, kernelOf, runAlone } from '../../src/agent/framework/index.js';
import { AgentSystem } from '../../src/agent/agents/system.js';
import { brainToolsOf, brainTools } from '../../src/agent/agents/brain.js';
import { AFTER_DEATH, BRAIN_TOOLS } from '../../src/agent/agents/points.js';
import { setSettings } from '../../src/agent/settings.js';

const call = (name, args = {}) => ({ id: `${name}-call`, name, arguments: args });
const look = { name: 'lookUp', description: 'Looks a thing up.', properties: { name: { type: 'string' } }, required: ['name'],
    perform: (agent, args, { source }) => Promise.resolve(`${agent.name} looked up ${args.name} for ${source}`) };
const moduleWith = setup => defineModule({ name: 'helper', setup });

function agentWith(replies = []) {
    setSettings({ agent_max_steps: 8, max_messages: 100 });
    const offered = [];
    const agent = { name: 'Andy', blocked_actions: [], bot: { inventory: { items: () => [] } }, actions: { stop: () => Promise.resolve() },
        history: { add: () => Promise.resolve(), save: () => Promise.resolve() }, routeResponse: () => Promise.resolve(),
        prompter: { use_brain: true, profile: { use_rp_agent: false }, handleRequest: (_role, _messages, tools) => {
            offered.push(tools.map(tool => tool.function.name));
            return Promise.resolve(['', [replies.shift() ?? call('wait')]]);
        } } };
    agent.agentSystem = new AgentSystem(agent);
    return { agent, system: agent.agentSystem, offered };
}

test('a module\'s tool is offered to the Brain after the built-in ones, run, and its result handed back', async () => {
    const { agent, system, offered } = agentWith([call('lookUp', { name: 'home' })]);
    runAlone(moduleWith(ctx => ctx.register(BRAIN_TOOLS, look)), agent);
    await system.handleMessage('Player', 'Where is home?');
    assert.deepEqual(offered[0], [...brainTools.map(tool => tool.function.name), 'lookUp']);
    assert.equal(offered.length, 2, 'the Brain goes on once it has the answer');
    assert.ok(system.brain.message_history.some(turn => turn.role === 'tool' && turn.content === 'Andy looked up home for Player'));
});

test('its arguments are checked, and a tool that throws tells the Brain why', async () => {
    const { agent, system } = agentWith();
    runAlone(moduleWith(ctx => {
        ctx.register(BRAIN_TOOLS, look);
        ctx.register(BRAIN_TOOLS, { ...look, name: 'broken', perform: () => { throw new Error('no such place'); } });
    }), agent);
    await assert.rejects(system.apply(call('lookUp', {}), 'Player'), /name/);
    await assert.rejects(system.apply(call('broken', { name: 'x' }), 'Player'), /no such place/);
});

test('the tools are the agent\'s own, leave with the module, and never take a name that is taken', () => {
    const one = agentWith().agent, other = agentWith().agent;
    runAlone(moduleWith(ctx => ctx.register(BRAIN_TOOLS, look)), one);
    assert.equal(brainToolsOf(one).length, brainTools.length + 1);
    assert.equal(brainToolsOf(other).length, brainTools.length);
    assert.throws(() => runAlone(defineModule({ name: 'second', setup: ctx => ctx.register(BRAIN_TOOLS, look) }), one), /lookUp/);
    assert.throws(() => runAlone(defineModule({ name: 'third', setup: ctx => ctx.register(BRAIN_TOOLS, { ...look, name: 'directTask' }) }), one), /directTask/);
    const kernel = kernelOf(one);
    kernel.dispose();
    assert.equal(brainToolsOf(one).length, brainTools.length);
});

test('what a module advises after a death is told with it', async t => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const { agent, system } = agentWith();
    system.onSpawn();
    const told = [];
    runAlone(moduleWith(ctx => ctx.provide(AFTER_DEATH, death => { told.push(death); return Promise.resolve('Don\'t go back for your things: it is night.'); })), agent);
    system.died();
    await system.recordDeath('slain by Zombie');
    system.respawned();
    t.mock.timers.tick(5000);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    assert.match(system.pendingWake.message, /slain by Zombie/);
    assert.match(system.pendingWake.message, /Don't go back/);
    assert.equal(told[0].times, 1);
    system.cancelTask();
});
