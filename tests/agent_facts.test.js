// SPDX-License-Identifier: CC0-1.0
// What the agent system, the prompter, the history and the modes tell of their work (src/utils/facts.js), each
// where it happens: the directive changing, work stopped from outside, a Brain tool's result, a goal, a Task tool's
// end, a reply that came back to work stopped or replaced meanwhile, the memory summary rewritten, and what a mode
// says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Facts } from '../src/utils/facts.js';
import { AgentSystem } from '../src/agent/agents/system.js';
import { Goals } from '../src/agent/goals/goals.js';
import { History } from '../src/agent/history.js';
import { Prompter } from '../src/models/prompter.js';
import { setSettings } from '../src/agent/settings.js';
import { modeSayingsOf, say } from '../src/agent/modes.js';

const call = (name, args = {}) => ({ id: `${name}-call`, name, arguments: args });
const turn = (...calls) => ['', calls];
const settle = () => new Promise(resolve => setImmediate(resolve));

// An agent system whose Brain and Task answer from scripts, with every fact it tells written down in order.
function system(t, brain = [], task = []) {
    t.after(() => setSettings({}));
    setSettings({ agent_max_steps: 8, agent_max_tool_calls: 10, max_messages: 100, host: 'local', port: 1, tool_narration: 'none' });
    let brainCalls = 0, taskCalls = 0;
    const said = [];
    const agent = {
        name: 'TestBot', blocked_actions: [],
        bot: Object.assign(new EventEmitter(), { worldIdentity: 'world-a', game: { dimension: 'overworld' }, inventory: { items: () => [] } }),
        actions: { stop: () => Promise.resolve(), currentActionLabel: '' },
        history: { getHistory: () => [], add: () => Promise.resolve(), save: () => Promise.resolve() },
        routeResponse: (source, text) => { said.push([source, text]); return Promise.resolve(); },
        prompter: {
            use_brain: true, profile: { use_rp_agent: false, tool_narration: 'none' }, replaceStrings: prompt => Promise.resolve(prompt),
            handleRequest: () => brain[brainCalls] ? Promise.resolve(brain[brainCalls++]) : Promise.reject(new Error('Unexpected Brain request')),
            requestTools: () => task[taskCalls] ? Promise.resolve(task[taskCalls++]) : Promise.reject(new Error('Unexpected Task request')),
            selectTaskModel: () => null,
        },
    };
    const agents = new AgentSystem(agent);
    agent.agentSystem = agents;
    t.after(() => agents.cancelTask());
    const told = [];
    for (const name of ['directive', 'interrupt', 'brain_tool', 'goal', 'tool_end', 'reply_dropped'])
        agents.events.on(name, fact => told.push([name, fact]));
    return { agents, agent, told, said };
}

test('a fact reaches every listener, and a listener that fails never reaches the code that told it', t => {
    t.mock.method(console, 'warn', () => {});
    const facts = new Facts();
    const heard = [];
    facts.on('thing', () => { throw new Error('listener broke'); });
    facts.on('thing', fact => heard.push(fact));
    assert.doesNotThrow(() => facts.tell('thing', { n: 1 }));
    facts.tell('thing');
    assert.deepEqual(heard, [{ n: 1 }, {}]);
    assert.equal(console.warn.mock.callCount(), 2);
});

test('a directive the Brain hands the Task is told when it starts and when it ends, with each Brain tool and Task tool', async t => {
    const { agents, told } = system(t, [turn(call('directTask', { objective: 'Check status' }))], [turn(call('stats')), turn(call('taskDone', { summary: 'Status checked' }))]);
    await agents.handleMessage('Player', 'Check status');
    await agents.activeTask;
    const directives = told.filter(([name]) => name === 'directive').map(([, fact]) => fact);
    assert.equal(directives.length, 2);
    assert.equal(directives[0].previous, null);
    assert.equal(directives[0].current.objective, 'Check status');
    assert.equal(directives[1].previous.objective, 'Check status');
    assert.equal(directives[1].current, null);
    assert.equal(directives[1].last.outcome, 'done', 'how it ended is known when its end is told');
    const brainTools = told.filter(([name]) => name === 'brain_tool').map(([, fact]) => [fact.call.name, typeof fact.result, fact.status]);
    assert.deepEqual(brainTools, [['directTask', 'string', 'ok']]);
    const toolEnds = told.filter(([name]) => name === 'tool_end').map(([, fact]) => fact);
    assert.ok(toolEnds.some(fact => fact.call.name === 'stats' && Number.isFinite(fact.ms) && fact.result), 'the Task\'s tool is told with its result and time');
    assert.equal(told.some(([name]) => name === 'interrupt'), false);
});

test('stopping work from outside the Brain tells what was stopped, before the directive is told to have ended', async t => {
    const { agents, told } = system(t);
    agents.task.performTask = () => new Promise(() => {});
    await agents.startDirective({ objective: 'Gather wood' }, 'Player');
    told.length = 0;
    agents.cancelTask();
    assert.deepEqual(told.map(([name]) => name), ['interrupt', 'directive']);
    assert.deepEqual(told[0][1], { what: 'Gather wood' });
    assert.equal(told[1][1].last.outcome, 'stopped');
    told.length = 0;
    agents.cancelTask();
    assert.deepEqual(told, [], 'with nothing going on, nothing is told');
});

test('a Brain reply that comes back after a stop is told as dropped, and launches nothing', async t => {
    const { agents, agent, told } = system(t);
    let release;
    agent.prompter.handleRequest = () => new Promise(resolve => { release = resolve; });
    const pending = agents.handleMessage('Player', 'Mine');
    await settle();
    agents.cancelTask();
    release(turn(call('directTask', { objective: 'Mine' })));
    await pending;
    assert.deepEqual(told.filter(([name]) => name === 'reply_dropped').map(([, fact]) => fact), [{ role: 'brain', reason: 'interrupted' }]);
    assert.equal(agents.currentDirective, null);
});

test('a line put into the character\'s voice before a stop is told as dropped, and never said', async t => {
    const { agents, agent, told, said } = system(t);
    agent.prompter.profile.use_rp_agent = true;
    let finish;
    agents.rp.transform = () => new Promise(resolve => { finish = resolve; }).then(text => { agents.rp.replies++; return text; });
    const pending = agents.say('Player', 'Done with the old task.', true);
    agents.cancelTask();
    finish('Old completion.');
    await pending;
    assert.deepEqual(said, []);
    assert.deepEqual(told.filter(([name]) => name === 'reply_dropped').map(([, fact]) => fact), [{ role: 'rp', reason: 'interrupted' }]);
});

test('goals tell each one added, completed (with how the check went) and removed', () => {
    const facts = new Facts();
    const told = [];
    facts.on('goal', fact => told.push(fact));
    const goals = new Goals({ events: facts });
    goals.addGoal('logs', 'get wood', 1, [], { item: 'oak_log', count: 2 });
    goals.addGoal('house');
    const bag = held => ({ inventory: { items: () => [{ name: 'oak_log', count: held }] } });
    assert.throws(() => goals.complete('logs', bag(1)), /inventory has 1/);
    goals.complete('logs', bag(2));
    goals.complete('house');
    goals.removeGoal('house');
    assert.throws(() => goals.complete('nothing'), /Unknown goal/);
    assert.deepEqual(told, [
        { op: 'add', name: 'logs', target: { item: 'oak_log', count: 2 } },
        { op: 'add', name: 'house', target: null },
        { op: 'complete', name: 'logs', target: { item: 'oak_log', count: 2 }, verified: false, error: 'Goal needs 2 oak_log; inventory has 1' },
        { op: 'complete', name: 'logs', target: { item: 'oak_log', count: 2 }, verified: true },
        { op: 'complete', name: 'house', target: null, verified: null },
        { op: 'remove', name: 'house' },
        { op: 'complete', name: 'nothing', target: null, verified: false, error: 'Unknown goal: nothing. You have no open goal.' },
    ]);
    assert.doesNotThrow(() => new Goals().addGoal('quiet'), 'goals with no one to tell work as before');
});

test('a conversation reply overtaken by a newer message is told as dropped; one to a player is kept', async () => {
    const prompter = {
        agent: { name: 'TestBot' }, profile: { conversing: '' }, convo_examples: null, events: new Facts(),
        checkCooldown: async () => {}, layoutRequest: async () => ({ system: 'System.', fresh: [] }),
        withFresh: async messages => messages, _saveLog: async () => {}, usage: { run: (role, fn) => fn() },
        chat_model: { sendRequest: async () => { prompter.most_recent_msg_time += 1; return 'An old answer.'; } },
    };
    const dropped = [];
    prompter.events.on('reply_dropped', fact => dropped.push(fact));
    assert.equal(await Prompter.prototype.promptConvo.call(prompter, []), '');
    assert.deepEqual(dropped, [{ role: 'conversation', reason: 'superseded' }]);
    assert.equal(await Prompter.prototype.promptConvo.call(prompter, [], true), 'An old answer.');
    assert.equal(dropped.length, 1);
});

test('the history tells the memory summary it wrote', async () => {
    const history = new History({ name: 'TestBot', prompter: { promptMemSaving: async () => 'Remembers the base at 0 64 0.' } });
    const summaries = [];
    history.events.on('summarized', fact => summaries.push(fact));
    assert.equal(await history.summarizeMemories([{ role: 'user', content: 'hi' }]), 'Remembers the base at 0 64 0.');
    assert.deepEqual(summaries, [{ memory: 'Remembers the base at 0 64 0.' }]);
});

test('what a mode says is told, in order, apart from the modes the model\'s code can reach', () => {
    const agent = { bot: { modes: { behavior_log: '' } }, shut_up: true };
    const heard = [];
    modeSayingsOf(agent.bot.modes).on('said', ({ message }) => heard.push(message));
    say(agent, 'Fleeing from zombie.');
    say(agent, 'Eating bread.');
    assert.deepEqual(heard, ['Fleeing from zombie.', 'Eating bread.']);
    assert.equal(agent.bot.modes.behavior_log, 'Fleeing from zombie.\nEating bread.\n', 'the log is kept as before');
    assert.deepEqual(Object.keys(agent.bot.modes), ['behavior_log'], 'nothing is added to the modes themselves');
});
