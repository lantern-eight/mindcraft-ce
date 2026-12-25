// SPDX-License-Identifier: CC0-1.0
// A job with `short_tool_list` on is offered a few tools, finds the others by words and runs them through one tool,
// with every check a call made directly gets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { getCommand } from '../../src/agent/commands/index.js';
import { getToolDefinitions } from '../../src/agent/commands/tool_registry.js';
import { runAlone } from '../../src/agent/framework/index.js';
import shortTools from '../../src/agent/short_tools/index.js';
import { CORE_TOOLS } from '../../src/agent/short_tools/core.js';
import { ShortToolList } from '../../src/agent/short_tools/short_list.js';
import { agentOn, completion, openaiModel } from '../helpers/model_stub.js';
import { tempDir } from '../helpers/temp_dir.js';

const root = process.cwd();
test.before(() => process.chdir(tempDir('short-tools-')));
test.after(() => process.chdir(root));

const offeredIn = pack => pack.tools.map(tool => tool.function.name);
const resultsIn = pack => pack.messages.filter(turn => turn.role === 'tool').map(turn => turn.content);
const use = (name, args) => completion('', [['useTool', JSON.stringify({ name, args })]]);
/** An agent with the module on, whose `!moveAway` and `!setMode` write down what they were called with. */
function shortAgent(t, line, { settings = {}, profile = {}, brain = [] } = {}) {
    const ran = [];
    for (const name of ['!moveAway', '!setMode', '!stats']) {
        const command = getCommand(name), { perform } = command;
        t.after(() => { command.perform = perform; });
        command.perform = (_agent, ...args) => { ran.push([name, ...args]); return `${name} done`; };
    }
    t.mock.method(console, 'warn', () => {});
    const model = openaiModel('m', line), brainModel = openaiModel('b', brain);
    const agent = agentOn({ chat: model, brain: brainModel }, { settings, profile });
    if (settings.blocked_actions) agent.blocked_actions = settings.blocked_actions;
    runAlone(shortTools, agent, { config: { short_tool_list: true } });
    return { agent, model, ran };
}

test('it is off until its setting, or the profile, turns it on', () => {
    assert.equal(shortTools.enabled({}), false);
    assert.equal(shortTools.enabled({ short_tool_list: true }), true);
    assert.equal(shortTools.enabled({ short_tool_list: false }, { short_tool_list: true }), true);
});

test('every tool of the core is one the code defines, so a renamed command is noticed', () => {
    const source = readdirSync(path.join(root, 'src/agent'), { recursive: true }).filter(file => file.endsWith('.js') && !/short_tools|user_messages/.test(file))
        .map(file => readFileSync(path.join(root, 'src/agent', file), 'utf8')).join('\n');
    assert.deepEqual([...CORE_TOOLS].filter(name => !new RegExp(`['"\`]!?${name}['"\`]`).test(source)), []);
});

test('the job is offered the core and the two tools, the same at every step, and the core is a good deal shorter', async t => {
    const { agent, model } = shortAgent(t, [completion('', [['stats']]), completion('', [['findTools', '{"query":"move away"}']]), completion('Done.')]);
    await agent.agentSystem.handleMessage('Player', 'hi');
    assert.equal(model.sent.length, 3);
    const names = offeredIn(model.sent[0]);
    assert.deepEqual(names.slice(-2), ['findTools', 'useTool']);
    assert.ok(names.includes('collectBlocks') && !names.includes('moveAway') && !names.includes('help'));
    assert.deepEqual(model.sent.map(pack => JSON.stringify(pack.tools)), Array(3).fill(JSON.stringify(model.sent[0].tools)));
    assert.ok(JSON.stringify(model.sent[0].tools).length < 0.7 * JSON.stringify(getToolDefinitions(agent)).length);
});

test('a tool is found by words and run by name, as if it had been called itself', async t => {
    const { agent, model, ran } = shortAgent(t, [completion('', [['findTools', '{"query":"moving away"}']]), use('moveAway', { distance: 5 }), use('!moveAway', '{"distance": 7}'), use('stats'), completion('Done.')]);
    const ended = [];
    agent.agentSystem.events.on('tool_end', fact => ended.push([fact.call.name, fact.ran, fact.result.status]));
    await agent.agentSystem.handleMessage('Player', 'step back');
    const results = resultsIn(model.sent.at(-1));
    assert.match(results[0], /^Run these with useTool:\nmoveAway\(distance: number\): /);
    assert.deepEqual(ran, [['!moveAway', 5], ['!moveAway', 7], ['!stats']]);
    assert.deepEqual(ended, [['findTools', undefined, 'ok'], ['useTool', 'moveAway', 'ok'], ['useTool', 'moveAway', 'ok'], ['useTool', 'stats', 'ok']]);
    assert.ok(agent.turns.some(turn => turn.content.startsWith('moveAway: ')), 'the history names the tool that ran');
});

test('a wrong name, wrong arguments and a blocked tool are refused as in a direct call, and a tool called by name alone runs', async t => {
    const { agent, model, ran } = shortAgent(t, [use('flyAway', {}), use('moveAway', { distance: 'far' }), use('moveAway', { blocks: 5 }), use('moveAway', 'five'),
        use('setMode', { mode_name: 'hunting', on: true }), use('useTool', {}), completion('', [['moveAway', '{"distance":3}']]), completion('Done.')],
    { settings: { blocked_actions: ['!setMode'], agent_max_tool_calls: 20, agent_max_steps: 20 } });
    await agent.agentSystem.handleMessage('Player', 'step back');
    const results = resultsIn(model.sent.at(-1));
    for (const [i, told] of [/flyAway not found/, /'distance' must be of type number/, /Unknown argument: blocks/, /'args' must be object/, /setMode not found or disabled/, /itself/].entries()) assert.match(results[i], told);
    assert.deepEqual(ran, [['!moveAway', 3]]);
    assert.ok(!JSON.stringify(model.sent[0].tools).includes('setMode'), 'a blocked tool is not among those to find');
});

test('the tools the Brain names win over the short list, and its Task ends the job through useTool too', async t => {
    const direct = tools => completion('', [['directTask', JSON.stringify({ objective: 'Step back', ...(tools ? { tools } : {}) })]]);
    const granted = shortAgent(t, [completion('', [['taskDone']])], { profile: { use_brain_agent: true }, brain: [direct(['moveAway'])] });
    await granted.agent.agentSystem.handleMessage('Player', 'step back');
    await granted.agent.agentSystem.activeTask;
    const names = offeredIn(granted.model.sent[0]);
    assert.ok(names.includes('moveAway') && names.includes('requestTools') && !names.includes('useTool') && !names.includes('collectBlocks'));
    const short = shortAgent(t, [use('taskDone', { summary: 'Stepped back' })], { profile: { use_brain_agent: true }, brain: [direct()] });
    await short.agent.agentSystem.handleMessage('Player', 'step back');
    await short.agent.agentSystem.activeTask;
    assert.ok(offeredIn(short.model.sent[0]).includes('taskDone') && !offeredIn(short.model.sent[0]).includes('requestTools'));
    assert.equal(short.agent.agentSystem.lastDirective.outcome, 'done');
});

test('words find a tool by its name first, then by what it says of itself and its arguments', () => {
    const define = (name, description, properties = {}) => ({ type: 'function', function: { name, description, parameters: { properties, required: Object.keys(properties) } } });
    const list = new ShortToolList(() => [define('stats', 'Your health and position.'), define('sortChests', 'Tidies the chests nearby.'),
        define('markChest', 'Says what a chest is for.'), define('compost', 'Makes bone meal.', { item: { type: 'string', description: 'What to put in the composter.', enum: ['kelp', 'seeds'] } }),
        define('loadFurnace', 'Loads a furnace with ore and leaves it.')]);
    const found = query => [...list.find(query).matchAll(/^(\w+)\(/gm)].map(match => match[1]);
    assert.deepEqual(found('sort my chests'), ['sortChests', 'markChest']);
    assert.deepEqual(found('smelting ores'), ['loadFurnace']);
    assert.deepEqual(found('bone meal'), ['compost']);
    assert.match(list.find('composter'), /compost\(item: kelp\|seeds\): Makes bone meal\.\n {2}item: What to put/);
    assert.match(list.find('health'), /On your own list already: stats/);
    assert.match(list.find('dragon'), /No tool fits "dragon".*sortChests, markChest, compost, loadFurnace/);
});
