// SPDX-License-Identifier: CC0-1.0
// Training traces: a whole run recorded through the real request path, Task loop and agent system, with a
// scripted model in place of a provider, and the module set up on the agent as its list sets it up (runAlone).
// What is checked is the trace a reader gets: each call as the model was given it, the events around it, and how
// they point at each other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Prompter } from '../../src/models/prompter.js';
import { AgentSystem } from '../../src/agent/agents/system.js';
import { DecisionService } from '../../src/agent/decisions.js';
import { codeAgentResponseFormat } from '../../src/agent/agents/responseFormat.js';
import { setSettings } from '../../src/agent/settings.js';
import { getCommand } from '../../src/agent/commands/index.js';
import { say } from '../../src/agent/modes.js';
import convoManager from '../../src/agent/conversation.js';
import { kernelOf, runAlone } from '../../src/agent/framework/index.js';
import { Facts } from '../../src/utils/facts.js';
import training, { installTrainingTraces, readRun, listRuns } from '../../src/agent/training/index.js';
import { tempDir } from '../helpers/temp_dir.js';
import { handling, replying } from '../helpers/turn.js';
import { actionsOver } from '../helpers/actions.js';

const root = process.cwd();
const work = tempDir('training-run-');
const API_KEY = 'sk-live-abcdef0123456789';
const performs = {};
// What the bot reads of itself each turn. The commands that report it are stubbed to print these.
const stubs = { '!stats': () => 'STATS health 20', '!inventory': () => 'INVENTORY oak_log: 3', '!entities': () => 'ENTITIES none',
    '!nearbyBlocks': () => 'BLOCKS grass_block' };

test.before(() => {
    // The prompter keeps its usage file under the folder the process runs in.
    process.chdir(work);
    writeFileSync(path.join(work, 'keys.json'), JSON.stringify({ SOME_API_KEY: API_KEY }));
    for (const [name, stub] of Object.entries(stubs)) {
        performs[name] = getCommand(name).perform;
        getCommand(name).perform = async () => stub();
    }
});
test.after(() => {
    for (const [name, perform] of Object.entries(performs)) getCommand(name).perform = perform;
    process.chdir(root);
});

const call = (id, name, args = {}) => ({ id, name, arguments: args });
const settle = () => new Promise(resolve => setImmediate(resolve));
// The process the agent runs in ends with this code, and the agent's modules are told so (endModulesNow).
const exited = (agent, code) => kernelOf(agent).end({ deadlineMs: 0, code });

// A model that answers each role from a list. A reply may be an Error to throw, or carry `hold`, a promise the
// reply waits for.
class Scripted {
    static prefix = 'scripted';
    constructor(script = {}) {
        this.model_name = 'scripted-1';
        this.params = { temperature: 0.2 };
        this.script = script;
        this.sent = [];
        // The model the provider says answered.
        this.served = 'scripted-1';
    }
    async next(role) {
        const reply = this.script[role]?.shift();
        if (!reply) throw new Error(`No scripted reply for ${role}`);
        if (reply.hold) await reply.hold;
        if (reply instanceof Error) throw reply;
        return reply;
    }
    async sendToolRequest(history, system, tools, _format, { role = 'task' } = {}) {
        this.sent.push({ role, history, system, tools });
        const reply = await this.next(role);
        const response = [reply.text || '', reply.calls || []];
        response.usage = { prompt_tokens: 100, completion_tokens: 20, cost: 0.001 };
        response.model = this.served;
        return response;
    }
    async sendRequest(turns, system) {
        this.sent.push({ role: 'text', history: turns, system });
        return (await this.next('text')).text;
    }
    async sendVisionRequest(turns, system) {
        this.sent.push({ role: 'vision', history: turns, system });
        return (await this.next('vision')).text;
    }
}

const ALLOW_SCRIPTED = [{ rule: 'test-model', provider: 'scripted', trainingUse: 'allowed' }];

// An agent with the real prompter and agent system, a stand-in bot, and a scripted model on every role. Its
// messages, its words and its actions go through the points the agent's own go through.
function make(t, script = {}, { profile = {}, training: own = {}, decisions = null, settings = {} } = {}) {
    setSettings({ base_profile: 'assistant', num_examples: 0, blocked_actions: [], agent_max_steps: 8, agent_max_tool_calls: 10,
        max_messages: 100, host: 'local', port: 1, tool_narration: 'none', allow_vision: true, ...settings });
    // Another of this MindServer's agents.
    t.mock.method(convoManager, 'isOtherAgent', name => name === 'OtherBot');
    const bot = Object.assign(new EventEmitter(), {
        entity: { position: { x: 1.26, y: 64, z: -3.04 } }, game: { dimension: 'overworld' }, health: 20, food: 18,
        time: { timeOfDay: 6000 }, inventory: { items: () => [{ name: 'oak_log', count: 2 }, { name: 'oak_log', count: 1 }] },
        players: { Player: {}, TestBot: {} }, registry: { version: { type: 'pc' } }, version: '26.3',
        modes: { behavior_log: '', flushBehaviorLog() { const log = this.behavior_log; this.behavior_log = ''; return log; } },
    });
    const turns = [], said = [];
    const finish = async (_label, fn) => ({ message: (await fn?.()) ?? 'done' });
    // Words said in open chat, and an answer, which goes to another bot's conversation when it is for one.
    const openReply = replying(async (_to, message) => { said.push(message); return 'chat'; });
    const agent = {
        name: 'TestBot', bot, blocked_actions: [], task: { task_id: null }, shut_up: false,
        self_prompter: { isStopped: () => true, handleUserPromptedCmd() {} }, liveSettings: { events: new Facts() },
        actions: { currentActionLabel: '', stop: () => Promise.resolve(), ...actionsOver(() => agent, finish) },
        history: {
            memory: '', events: new Facts(), getHistory: () => structuredClone(turns), save: () => Promise.resolve(),
            add: (name, content) => { turns.push({ role: name === 'system' ? 'system' : name === 'TestBot' ? 'assistant' : 'user', content }); return Promise.resolve(); },
            // As the history's own does, it tells the summary it wrote.
            async summarizeMemories() { const memory = 'The player asked for logs.'; this.events.tell('summarized', { memory }); return memory; },
        },
        handleMessage: handling((source, message, ...rest) => agent.agentSystem.handleMessage(source, message, ...rest)),
        routeResponse: replying(async (to, message) => {
            if (agent.shut_up) return null;
            if (to === 'OtherBot') return 'bot';
            await agent._openChat(message);
            return 'chat';
        }),
        _openChat: async message => { said.push(message); },
        openChat(message) { return openReply.call(this, null, message); },
        // As the agent's own does: the work in hand is stopped first, then the modules are told why it ends.
        cleanKill(message = 'Killing agent process...', code = 1) {
            this.agentSystem?.cancelTask();
            return kernelOf(this).end({ deadlineMs: 0, reason: String(message), code });
        },
    };
    const prompter = new Prompter(agent, { name: 'TestBot', model: 'ollama/test', cooldown: 0, use_brain_agent: true, use_rp_agent: false, ...profile });
    agent.prompter = prompter;
    prompter.convo_examples = prompter.coding_examples = { createExampleMessage: async () => 'Examples: none' };
    prompter.skill_libary = { getRelevantSkillDocs: async () => 'skill docs' };
    const model = new Scripted(script);
    prompter.chat_model = prompter.code_model = prompter.vision_model = prompter.brain_model = prompter.task_model = prompter.rp_model = model;
    prompter.usage.instrument(model);
    agent.decisions = decisions ? new DecisionService(agent, decisions.config, { fetcher: decisions.fetcher }) : { enabled: false };
    if (prompter.use_tools) agent.agentSystem = new AgentSystem(agent);
    const traces = path.join(tempDir('training-traces-'), 'traces');
    const config = { training: { capture: true, rules: ALLOW_SCRIPTED, ...own }, decisions: decisions?.config, host: 'local' };
    const installed = runAlone(training, agent, { config, root: traces });
    t.after(() => agent.agentSystem?.cancelTask());
    const run = () => readRun(listRuns(traces)[0]);
    return { agent, prompter, model, bot, said, traces, installed, config, run, system: agent.agentSystem };
}

test('a Brain run is recorded call by call, with the events that tie the calls together', async t => {
    const { agent, system, run, said } = make(t, {
        brain: [
            { calls: [call('b1', 'addGoal', { name: 'logs', item: 'oak_log', count: 3 })] },
            { calls: [call('b2', 'directTask', { objective: 'Collect 3 oak logs', briefing: 'There are oaks nearby.' })] },
        ],
        task: [
            { text: '<think>I should look first.</think>Checking my state.', calls: [call('t1', 'stats')] },
            { calls: [call('t2', 'taskDone', { summary: 'Collected 3 oak logs.' })] },
        ],
    });
    await agent.handleMessage('Player', 'get me three logs');
    await system.activeTask;
    agent.cleanKill('Exiting.', 0);

    const { manifest, calls, events, text, json } = run();
    assert.deepEqual(calls.map(c => [c.callId, c.role, c.kind, c.status]),
        [['c1', 'brain', 'tools', 'ok'], ['c2', 'brain', 'tools', 'ok'], ['c3', 'task', 'tools', 'ok'], ['c4', 'task', 'tools', 'ok']]);

    // The manifest says what the run is and whether it may be trained on.
    assert.equal(manifest.botName, 'TestBot');
    assert.equal(manifest.schema, 2);
    assert.equal(manifest.fork.line, 'main', 'which release line made the run');
    assert.deepEqual(manifest.mode, { brain: true, rp: false, functionCalling: true });
    assert.deepEqual(manifest.endpoints.map(e => [e.role, e.provider, e.model, e.host, e.trainingUse, e.rule]),
        [['brain', 'scripted', 'scripted-1', 'custom', 'allowed', 'test-model'], ['task', 'scripted', 'scripted-1', 'custom', 'allowed', 'test-model']]);
    assert.equal(manifest.trainingUse, 'allowed');
    assert.deepEqual(manifest.players, ['Player']);
    assert.ok(manifest.endedAt);
    assert.equal(json(manifest.settings).host, 'local');
    assert.equal(json(manifest.profile).name, 'TestBot');
    assert.equal(manifest.calls, 4);

    // A Task call holds everything needed to ask the same thing again.
    const first = calls[2];
    assert.equal(first.provider, 'scripted');
    assert.equal(first.model, 'scripted-1');
    assert.equal(first.servedModel, undefined, 'the model asked for answered');
    assert.deepEqual(first.params, { temperature: 0.2 });
    assert.equal(first.template.key, 'task_agent');
    assert.equal(text(first.template.hash), agent.prompter.profile.task_agent);
    assert.match(text(first.system), /Objective: Collect 3 oak logs/);
    assert.match(text(first.system), /There are oaks nearby\./);
    const tools = json(first.tools).map(tool => tool.function.name);
    assert.ok(tools.includes('stats') && tools.includes('taskDone'));
    assert.deepEqual(first.messages, [{ role: 'user', content: 'Collect 3 oak logs' }], 'the conversation, without the fresh block');
    assert.match(first.fresh.text, /STATS health 20/);
    assert.match(first.fresh.parts.$STATS, /^STATS health 20/);
    assert.equal(first.fresh.parts.$INVENTORY, 'INVENTORY oak_log: 3');
    assert.equal(first.reply.content, '<think>I should look first.</think>Checking my state.', 'the reply is kept raw');
    assert.deepEqual(first.reply.toolCalls, [{ id: 't1', name: 'stats', arguments: {} }]);
    assert.deepEqual(first.usage, { promptTokens: 100, completionTokens: 20, cachedTokens: 0, cacheWriteTokens: 0, costUsd: 0.001 });
    assert.deepEqual(first.state, { pos: [1.3, 64, -3], dim: 'overworld', health: 20, food: 18, inventory: { oak_log: 3 }, timeOfDay: 6000 });
    assert.equal(first.ctx.step, 1);
    assert.ok(first.latencyMs >= 0 && first.ts > 0);

    // The second Task call's conversation carries the first reply and its tool result, in OpenAI's shape.
    const second = calls[3];
    assert.equal(second.ctx.step, 2);
    assert.equal(second.ctx.directiveId, first.ctx.directiveId);
    assert.deepEqual(second.messages.map(m => m.role), ['user', 'assistant', 'tool']);
    assert.equal(second.messages[1].tool_calls[0].id, 't1');
    assert.equal(second.messages[2].tool_call_id, 't1');
    assert.equal(second.messages[2].content, 'STATS health 20');
    assert.equal(second.retryOf, undefined);

    // What woke the Brain each time.
    assert.deepEqual(calls.slice(0, 2).map(c => c.ctx.wake), ['player_message', 'follow_up']);
    assert.equal(calls[0].template.key, 'brain_agent');

    // The events, in order, each numbered.
    assert.deepEqual(events.map(e => e.seq), events.map((_, i) => i + 1));
    assert.deepEqual(events.map(e => e.type), ['run_start', 'chat_in', 'goal', 'tool_end', 'directive_start', 'tool_end',
        'tool_end', 'tool_end', 'directive_end', 'run_end']);
    const byType = type => events.filter(e => e.type === type);
    assert.deepEqual({ ...byType('chat_in')[0], seq: 0, ts: 0 }, { seq: 0, ts: 0, type: 'chat_in', from: 'Player', text: 'get me three logs', kind: 'player' });
    assert.deepEqual(byType('goal')[0].target, { item: 'oak_log', count: 3 });
    const start = byType('directive_start')[0], end = byType('directive_end')[0];
    assert.equal(start.objective, 'Collect 3 oak logs');
    assert.equal(start.byCall, 'c2', 'the directive names the Brain call that made it');
    assert.equal(start.directiveId, first.ctx.directiveId);
    assert.equal(start.source, 'Player');
    assert.equal(end.directiveId, start.directiveId);
    assert.equal(end.outcome, 'done');
    assert.equal(end.steps, 2);
    assert.equal(end.summary, 'Collected 3 oak logs.');
    assert.deepEqual(end.state.inventory, { oak_log: 3 });
    // A tool result names the model call that asked for it: the Brain's own tools, then the Task's.
    const [addGoal, directTask, stats, done] = byType('tool_end');
    assert.deepEqual([addGoal.callId, addGoal.toolCallId, addGoal.name, addGoal.status], ['c1', 'b1', 'addGoal', 'ok']);
    assert.deepEqual([directTask.callId, directTask.name, directTask.text], ['c2', 'directTask', 'Task assigned.']);
    assert.deepEqual([stats.callId, stats.toolCallId, stats.name, stats.status, stats.text], ['c3', 't1', 'stats', 'ok', 'STATS health 20']);
    assert.deepEqual([done.callId, done.toolCallId, done.name], ['c4', 't2', 'taskDone']);
    assert.ok(stats.durationMs >= 0);
    // A call says which events happened while it was out.
    assert.deepEqual(first.seq, { before: directTask.seq, after: directTask.seq });
    assert.equal(second.seq.before, stats.seq);
    assert.equal(byType('run_end')[0].reason, 'Exiting.');
    assert.deepEqual(said, []);
});

test('a reply that came back after the work was cancelled is marked, and a stop is an interrupt', async t => {
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    const { agent, system, run } = make(t, {
        brain: [{ calls: [call('b1', 'directTask', { objective: 'Dig a hole' })] }],
        task: [{ hold, text: 'Digging.', calls: [call('t1', 'stats')] }],
    });
    await agent.handleMessage('Player', 'dig a hole');
    await settle();
    // The work is cancelled while the model is answering, and the answer then arrives.
    system.task.cancelJob = true;
    release();
    await system.activeTask;
    await agent.handleMessage('Player', 'stop');

    const { calls, events } = run();
    const task = calls.find(c => c.role === 'task');
    assert.equal(task.status, 'ok');
    const dropped = events.find(e => e.type === 'reply_dropped');
    assert.deepEqual([dropped.callId, dropped.reason], [task.callId, 'interrupted']);
    assert.equal(events.some(e => e.type === 'tool_end' && e.callId === task.callId), false, 'its tool call never ran');
    const interrupt = events.find(e => e.type === 'interrupt');
    assert.deepEqual([interrupt.by, interrupt.what], ['Player', 'Dig a hole']);
    const end = events.find(e => e.type === 'directive_end');
    assert.equal(end.outcome, 'stopped');
    assert.ok(interrupt.seq < end.seq);
});

test('a Brain reply the agent system threw away is marked too', async t => {
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    const { system, run, said } = make(t, { brain: [{ hold, text: 'Hello!' }] });
    // The message's own test of whether it was interrupted turns true while the Brain is answering.
    let interrupted = false;
    const handled = system.handleMessage('Player', 'hi', () => interrupted);
    await settle();
    interrupted = true;
    release();
    await handled;

    const { calls, events } = run();
    assert.deepEqual(calls.map(c => [c.role, c.status]), [['brain', 'ok']]);
    assert.deepEqual(events.filter(e => e.type === 'reply_dropped').map(e => [e.callId, e.reason]), [[calls[0].callId, 'interrupted']]);
    assert.deepEqual(said, [], 'and it was not said');
});

test('a model that calls stop while it answers a player has not interrupted that answer', async t => {
    const { agent, run, said } = make(t, { conversation: [{ calls: [call('c1', 'stop')] }, { text: 'Stopped.' }] }, { profile: { use_brain_agent: false } });
    Object.assign(agent, { clearBotLogs() {} });
    agent.actions.cancelResume = () => {};
    agent.self_prompter.isActive = () => false;
    await agent.handleMessage('Player', 'cancel the digging');
    assert.deepEqual(run().events.filter(e => e.type === 'interrupt'), []);
    assert.deepEqual(said, ['Stopped.']);
});

test('a Task that calls stop while working its job has not interrupted the job', async t => {
    const { agent, system, run } = make(t, {
        brain: [{ calls: [call('b1', 'directTask', { objective: 'Dig a hole' })] }],
        task: [{ calls: [call('t1', 'stop')] }, { calls: [call('t2', 'taskDone', { summary: 'Dug a hole.' })] }],
    });
    Object.assign(agent, { clearBotLogs() {} });
    agent.actions.cancelResume = () => {};
    await agent.handleMessage('Player', 'dig a hole');
    await system.activeTask;
    const { events } = run();
    assert.deepEqual(events.filter(e => e.type === 'interrupt'), []);
    assert.deepEqual(events.filter(e => e.type === 'directive_end').map(e => e.outcome), ['done']);
});

test('a shutdown in the middle of work records the stop before the run ends', async t => {
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    t.after(() => release());
    const { agent, run } = make(t, {
        brain: [{ calls: [call('b1', 'directTask', { objective: 'Dig a hole' })] }],
        task: [{ hold, text: 'Digging.' }],
    });
    await agent.handleMessage('Player', 'dig a hole');
    await settle();
    agent.cleanKill('Stopped (SIGINT).', 0);
    // The process then exits, and the end that came first is the one told.
    exited(agent, 0);

    const { events, manifest } = run();
    assert.deepEqual(events.slice(-3).map(e => e.type), ['interrupt', 'directive_end', 'run_end']);
    assert.equal(events.at(-3).by, 'system');
    assert.equal(events.at(-2).outcome, 'stopped');
    assert.equal(events.at(-1).reason, 'Stopped (SIGINT).');
    assert.ok(manifest.endedAt);
});

test('a model that answered in place of the one asked for is judged by the rules as well', async t => {
    const only = [{ rule: 'named-model', provider: 'scripted', model: 'scripted-1', trainingUse: 'allowed' }];
    const { agent, model, run } = make(t, { brain: [{ text: 'Hi!' }] }, { training: { rules: only } });
    model.served = 'another-model';
    await agent.handleMessage('Player', 'hi');
    agent.cleanKill('done');

    const { manifest, calls } = run();
    assert.equal(calls[0].servedModel, 'another-model');
    assert.deepEqual(manifest.endpoints.map(e => [e.model, e.served ?? false, e.trainingUse, e.rule]),
        [['scripted-1', false, 'allowed', 'named-model'], ['another-model', true, 'unknown', null]]);
    assert.equal(manifest.trainingUse, 'not_allowed');
});

test('a model named by a file\'s path is recorded by the file\'s name', async t => {
    const { agent, model, run } = make(t, { brain: [{ text: 'Hi!' }] });
    model.model_name = model.served = '/somewhere/private/transcript.json';
    await agent.handleMessage('Player', 'hi');
    agent.cleanKill('done');
    const { manifest, calls } = run();
    assert.equal(calls[0].model, 'transcript.json');
    assert.deepEqual(manifest.endpoints.map(e => e.model), ['transcript.json']);
});

test('a picture request the asker gave up on is not recorded as answered', async t => {
    let late;
    const slow = new Promise(resolve => { late = setTimeout(resolve, 300); });
    t.after(() => clearTimeout(late));
    const { prompter, run } = make(t, { vision: [{ hold: slow, text: 'A birch forest.' }] }, { profile: { request_timeout_seconds: 0.05 } });
    // Asked by the Task, with its own instructions: a picture request all the same.
    await assert.rejects(prompter.requestVision([{ role: 'user', content: 'What is this?' }], 'Describe the build.', Buffer.from([0xff, 0xd8, 0xff, 1]), 'task'));
    await slow;
    await settle();

    const { calls } = run();
    assert.deepEqual(calls.map(c => [c.role, c.status, c.template ?? null, c.reply ?? null]), [['vision', 'timeout', null, null]]);
});

test('a failed request is recorded with how it failed', async t => {
    // A reply that comes long after the request's time limit. The timer also keeps the test's process waiting:
    // the limit's own timer does not.
    let late;
    const slow = new Promise(resolve => { late = setTimeout(resolve, 5000); });
    t.after(() => clearTimeout(late));
    let release;
    const held = new Promise(resolve => { release = resolve; });
    const { prompter, model, run } = make(t, { task: [new Error('503 from the provider'), { hold: slow }, { hold: held }] },
        { profile: { request_timeout_seconds: 0.05 } });
    const messages = [{ role: 'user', content: 'Player: hi' }];
    const tools = [{ type: 'function', function: { name: 'stats', description: '', parameters: { type: 'object', properties: {} } } }];
    await assert.rejects(prompter.requestTools(messages, 'System.', tools, null, model, 'task'), /503/);
    await assert.rejects(prompter.requestTools([...messages, { role: 'user', content: 'Player: hello?' }], 'System.', tools, null, model, 'task'));
    const pending = prompter.requestTools([...messages, { role: 'user', content: 'Player: anyone?' }], 'System.', tools, null, model, 'task');
    await settle();
    prompter.cancelPending('task');
    await assert.rejects(pending, /cancelled/);
    release();

    const { calls } = run();
    assert.deepEqual(calls.map(c => c.status), ['error', 'timeout', 'cancelled']);
    assert.equal(calls[0].error, '503 from the provider');
    assert.equal(calls[0].reply, undefined);
    assert.deepEqual(calls[0].messages, messages);
});

test('a reply that could not be used is a failed call, and the next one shows what the model was told of it', async t => {
    const { agent, run } = make(t, { brain: [{ calls: [] }, { calls: [call('b1', 'say', { message: 'Hello.' })] }] });
    t.mock.method(console, 'warn', () => {});
    await agent.handleMessage('Player', 'hi');
    agent.cleanKill('Exiting.', 0);
    const { calls: [failed, answered] } = run();
    assert.deepEqual([failed.status, failed.error, failed.reply, failed.usage.completionTokens], ['error', 'Provider returned an empty completion', undefined, 20]);
    assert.equal(answered.status, 'ok');
    assert.deepEqual(answered.messages.slice(0, -1), failed.messages);
    assert.match(answered.messages.at(-1).content, /^\[Reply not used\] .*was empty/);
    assert.deepEqual([failed.ctx.wake, answered.ctx.wake], ['player_message', 'player_message'], 'the correction is not what woke the Brain');
    assert.equal(answered.retryOf, undefined, 'it is not the very same request');
});

test('a model that failed and the one asked in its place are two calls, each with the model it went to', async t => {
    const worker = { id: 'other', model: 'ollama/other' };
    const { agent, prompter, run } = make(t, { brain: [new Error('HTTP 500')] }, { profile: { model_selection: { enabled: true, fallback_model: 'other', models: [worker] } } });
    t.mock.method(console, 'warn', () => {});
    const other = Object.assign(new Scripted({ brain: [{ calls: [call('b1', 'say', { message: 'Hello.' })] }] }), { model_name: 'scripted-2', served: 'scripted-2' });
    prompter.task_models.set('other', prompter.usage.instrument(other));
    await agent.handleMessage('Player', 'hi');
    agent.cleanKill('Exiting.', 0);
    const { calls, manifest } = run();
    assert.deepEqual(calls.map(c => [c.callId, c.model, c.status, c.retryOf]), [['c1', 'scripted-1', 'error', undefined], ['c2', 'scripted-2', 'ok', 'c1']]);
    assert.deepEqual(manifest.endpoints.map(e => e.model), ['scripted-1', 'scripted-2']);
});

test('the same request sent again says which call it repeats', async t => {
    const { prompter, model, run } = make(t, { task: [new Error('overloaded'), { text: 'Hello.' }] });
    const messages = [{ role: 'user', content: 'Player: hi' }];
    await assert.rejects(prompter.requestTools(messages, 'System.', [], null, model, 'task'));
    await prompter.requestTools(messages, 'System.', [], null, model, 'task');
    const { calls } = run();
    assert.equal(calls[0].retryOf, undefined);
    assert.equal(calls[1].retryOf, 'c1');
    assert.equal(calls[1].tools, undefined, 'no tool list when none was offered');
});

test('a code writer\'s request is recorded as coding, apart from the Task\'s own', async t => {
    const { prompter, model, run } = make(t, { task: [{ text: '{"code":"await skills.wait(1);"}' }] });
    await prompter.requestTools([{ role: 'user', content: 'Write it.' }], 'You write code.', [], codeAgentResponseFormat, model);
    const [only] = run().calls;
    assert.equal(only.role, 'coding');
    assert.equal(only.template.key, 'code_agent');
    assert.deepEqual(only.responseFormat, codeAgentResponseFormat);
});

test('an image sent to the model is stored once as a blob, or left out when images are off', async t => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const picture = path.join(tempDir('training-image-'), 'shot.png');
    writeFileSync(picture, png);
    const history = () => [{ role: 'user', content: 'Look.' },
        { role: 'tool', name: 'observePosition', tool_call_id: 'v1', content: 'Screenshot taken.', attachments: [{ type: 'image', mimeType: 'image/png', path: picture }] }];
    // Only a model set up for images in tool results is sent them.
    const asQwen = model => { Object.getPrototypeOf(model).constructor = class { static prefix = 'qwen'; }; model.capabilities = { tool_image_input: true }; };

    for (const includeImages of [true, false]) {
        const { prompter, model, run } = make(t, { task: [{ text: 'A tree.' }, { text: 'Still a tree.' }] },
            { settings: { native_vision: true, fair_play: 'off' }, training: { includeImages } });
        Object.setPrototypeOf(model, Object.create(Scripted.prototype));
        asQwen(model);
        await prompter.requestTools(history(), 'System.', [], null, model, 'task');
        await prompter.requestTools([...history(), { role: 'user', content: 'Again.' }], 'System.', [], null, model, 'task');
        const { calls, blob } = run();
        const parts = calls[0].messages[1].content;
        assert.equal(parts[0].text, 'Screenshot taken.');
        if (includeImages) {
            assert.match(parts[1].blob, /^[0-9a-f]{64}\.png$/);
            assert.deepEqual(blob(parts[1].blob), png);
            assert.equal(calls[1].messages[1].content[1].blob, parts[1].blob, 'the same picture is one blob');
        } else assert.deepEqual(parts[1], { type: 'image', omitted: true });
        assert.ok(!JSON.stringify(calls).includes('base64'));
    }
});

test('plain completions are recorded too: chat without tools, memory summaries, picture descriptions', async t => {
    const { prompter, agent, run } = make(t, { text: [{ text: 'Hello there!' }, { text: 'The player said hi.' }], vision: [{ text: 'A birch forest.' }] },
        { profile: { use_function_calling: false, use_brain_agent: false } });
    const messages = [{ role: 'user', content: 'Player: hi' }];
    assert.equal(await prompter.promptConvo(messages, true), 'Hello there!');
    assert.equal(await prompter.promptMemSaving(messages), 'The player said hi.');
    assert.equal(await prompter.promptVision([], Buffer.from([0xff, 0xd8, 0xff, 1])), 'A birch forest.');
    assert.equal(await agent.history.summarizeMemories([]), 'The player asked for logs.');

    const { calls, events, text, manifest } = run();
    assert.deepEqual(calls.map(c => [c.role, c.kind, c.status]), [['conversation', 'text', 'ok'], ['summary', 'text', 'ok'], ['vision', 'text', 'ok']]);
    assert.deepEqual(manifest.mode, { brain: false, rp: false, functionCalling: false });
    const [chat, summary, vision] = calls;
    assert.deepEqual(chat.messages, messages, 'the fresh block is stored apart');
    assert.match(chat.fresh.text, /STATS health 20/);
    assert.equal(chat.reply.content, 'Hello there!');
    assert.equal(chat.template.key, 'conversing');
    assert.equal(chat.tools, undefined);
    assert.doesNotMatch(JSON.stringify(summary.messages), /Player: hi/, 'the turns are in the prompt');
    assert.match(text(summary.system), /Player: hi/);
    assert.match(vision.image, /^[0-9a-f]{64}\.jpg$/);
    const saved = events.find(e => e.type === 'memory_saved');
    assert.equal(text(saved.hash), 'The player asked for logs.');
});

test('typed decisions are recorded in a log of their own, without the key that asked', async t => {
    const fetcher = async () => ({ ok: true, json: async () => ({ usage: { cost: 0.0002 },
        answers: { status: { type: 'choice', choice: 'done', confidence: 0.9 } } }) });
    const { agent, run } = make(t, {}, { decisions: { config: { enabled: true, provider: 'typesafe', api_key: API_KEY }, fetcher } });
    assert.equal(await agent.decisions.taskStatus('Collect logs', [{ name: 'stats', status: 'ok' }]), 'done');
    agent.decisions.fetcher = async () => ({ ok: false, status: 500 });
    assert.equal(await agent.decisions.taskStatus('Collect logs', []), null);
    agent.cleanKill('done');

    const { decisions, manifest } = run();
    assert.deepEqual(decisions.map(d => [d.callId, d.purpose, d.provider, d.status]), [['d1', 'task_status', 'typesafe', undefined], ['d2', 'task_status', 'typesafe', 'error']]);
    assert.equal(decisions[0].state.objective, 'Collect logs');
    assert.ok(decisions[0].questions.status);
    assert.deepEqual(decisions[0].answers, { status: { choice: 'done', confidence: 0.9 } });
    assert.equal(decisions[0].costUsd, 0.0002);
    assert.match(decisions[1].error, /HTTP 500/);
    assert.deepEqual(manifest.endpoints.map(e => [e.role, e.host, e.trainingUse]), [['decisions', 'api.typesafe.ai', 'unknown']]);
    assert.equal(manifest.trainingUse, 'not_allowed');
    assert.equal(manifest.decisions, 2);
});

test('what the bot hears, says and suffers is recorded as events', async t => {
    const { agent, bot, run } = make(t, { brain: [{ text: 'Hi!' }, { text: 'Hello bot.' }] });
    bot.emit('spawn');
    bot.emit('playerJoined', { username: 'Visitor' });
    bot.emit('playerJoined', { username: 'TestBot' });
    await agent.handleMessage('OtherBot', 'hello from a bot');
    await agent.handleMessage('system', 'You respawned.');
    await agent.routeResponse('Player', 'On my way.');
    await agent.openChat('I am on fire!');
    agent.shut_up = true;
    await agent.routeResponse('Player', 'not said');
    agent.shut_up = false;

    // A mode acting, with what the modes said since the last one.
    say(agent, 'I am on fire!');
    await agent.actions.runAction('mode:self_preservation', async () => {});
    say(agent, 'Fleeing from zombie.');
    await agent.actions.runAction('mode:cowardice', () => 'Ran from the zombie (far enough).\n');
    // The log is emptied when the model is shown it, and the modes then say again what they said before.
    bot.modes.flushBehaviorLog();
    say(agent, 'I am on fire!');
    say(agent, 'Fleeing from zombie.');
    await agent.actions.runAction('mode:cowardice', () => '');
    await agent.actions.runAction('action:collectBlocks', async () => {});

    // A death is one event, whichever of its two halves the game sends first.
    bot.emit('death');
    bot.emit('messagestr', 'TestBot was slain by Zombie', 'system', { translate: 'death.attack.mob' });
    bot.emit('messagestr', 'TestBot fell from a high place', 'system', { translate: 'death.fell.accident.generic' });
    bot.emit('death');
    bot.emit('messagestr', 'Player fell from a high place', 'system', { translate: 'death.fell.accident.generic' });
    bot.emit('death');
    exited(agent, 0);

    const { events, manifest } = run();
    assert.equal(manifest.edition, 'java');
    assert.equal(manifest.minecraftVersion, '26.3');
    assert.deepEqual(manifest.players, ['Player', 'Visitor'], 'everyone seen but the bot itself, and not another bot');
    const of = type => events.filter(e => e.type === type);
    assert.deepEqual(of('chat_in').map(e => [e.from, e.kind]), [['OtherBot', 'bot'], ['system', 'system']]);
    // An answer to another bot went to its conversation, not to the game's chat; a bot told to be quiet said nothing.
    assert.deepEqual(of('chat_out').map(e => [e.text, e.to, e.via ?? null]), [['Hi!', 'OtherBot', 'bot_conversation'], ['Hello bot.', 'system', null],
        ['On my way.', 'Player', null], ['I am on fire!', null, null]]);
    assert.deepEqual(of('mode').map(e => [e.name, e.what]), [['self_preservation', 'I am on fire!'], ['cowardice', 'Fleeing from zombie.'],
        ['cowardice', 'I am on fire!\nFleeing from zombie.']]);
    assert.deepEqual(of('mode').map(e => e.ended ?? null), ['done', 'Ran from the zombie (far enough).', null], 'how it ended, where the action says');
    assert.deepEqual(of('death').map(e => e.message), ['TestBot was slain by Zombie', 'TestBot fell from a high place', null]);
    assert.deepEqual(of('death')[0].pos, [1.3, 64, -3]);
    assert.equal(events.at(-1).type, 'run_end');
    assert.equal(events.at(-1).reason, 'exit:0');
    assert.ok(manifest.endedAt);
});

test('no API key is written, wherever it turns up', async t => {
    const { prompter, model, agent, run } = make(t, { task: [{ text: `Your key is ${API_KEY}.` }], brain: [{ text: 'Stopping.' }] });
    await prompter.requestTools([{ role: 'user', content: `Player: my key is ${API_KEY}` }], `Key: ${API_KEY}`, [], null, model, 'task');
    await agent.handleMessage('Player', `stop ${API_KEY}`);
    const { calls, events, text } = run();
    assert.equal(calls[0].reply.content, 'Your key is [secret].');
    assert.equal(calls[0].messages[0].content, 'Player: my key is [secret]');
    assert.equal(text(calls[0].system), 'Key: [secret]');
    assert.equal(events.find(e => e.type === 'chat_in').text, 'stop [secret]');
});

test('settings changed while a run is recorded are part of it, and a key they bring is never written', async t => {
    const { agent, config, run } = make(t);
    const KEY = 'decision-key-brought-later';
    Object.assign(config, { max_messages: 30, decisions: { enabled: true, api_key: KEY } });
    agent.liveSettings.events.tell('changed', { changed: ['max_messages', 'decisions'] });
    await agent.handleMessage('Player', `stop ${KEY}`);
    const { manifest, events, json } = run();
    const event = events.find(each => each.type === 'settings_changed');
    assert.deepEqual(event.changed, ['max_messages', 'decisions']);
    assert.equal(json(event.settings).max_messages, 30);
    assert.equal(json(event.settings).decisions.api_key, '[secret]');
    assert.equal(json(event.profile).name, 'TestBot');
    assert.equal(json(manifest.settings).max_messages, undefined, 'the manifest holds those it started with');
    assert.equal(events.find(each => each.type === 'chat_in').text, 'stop [secret]');
});

test('a run whose recording is changed or turned off ends then, and the next is a run of its own', t => {
    const { agent, config, traces } = make(t);
    const kernel = kernelOf(agent);
    config.training = { ...config.training, maxRunMb: 50 };
    kernel.renew(['training']);
    config.training = { capture: false };
    kernel.renew(['training']);
    const runs = listRuns(traces).map(readRun);
    assert.equal(runs.length, 2);
    for (const { events, manifest } of runs) {
        assert.deepEqual([events.at(-1).type, events.at(-1).reason], ['run_end', 'settings changed']);
        assert.ok(manifest.endedAt);
        assert.equal(manifest.events, events.length);
    }
});

test('left to itself, a bot records under training/<bot>, outside the folder of its own state', t => {
    // bots/<bot>/ is copied, put back and cleared as a whole. A record of what was played is none of that.
    setSettings({ base_profile: 'assistant', num_examples: 0, blocked_actions: [] });
    const agent = { name: 'TestBot', prompter: { profile: {} } };
    assert.ok(installTrainingTraces(agent, { config: { training: { capture: true } } }));
    kernelOf(agent).end({ deadlineMs: 0, reason: 'test over' });
    const runs = listRuns(path.join(work, 'training', 'TestBot'));
    assert.equal(runs.length, 1);
    assert.equal(readRun(runs[0]).manifest.botName, 'TestBot');
    assert.equal(readRun(runs[0]).events.at(-1).reason, 'test over');
    assert.equal(existsSync(path.join(work, 'bots', 'TestBot', 'training')), false);
});

test('with recording off, or nowhere to record, the agent is left as it was', t => {
    const off = make(t, {}, { training: { capture: false } });
    assert.equal(off.installed, null);
    assert.equal(kernelOf(off.agent).module('training'), null, 'a module its settings leave off is not added');
    assert.deepEqual(listRuns(off.traces), []);

    setSettings({ base_profile: 'assistant', num_examples: 0, blocked_actions: [] });
    const blocked = path.join(tempDir('training-blocked-'), 'a-file');
    writeFileSync(blocked, 'in the way');
    const agent = { name: 'TestBot', prompter: { profile: {} } };
    const warnings = [], warn = console.warn;
    console.warn = message => warnings.push(message);
    try { assert.equal(installTrainingTraces(agent, { config: { training: { capture: true } }, root: blocked }), null); }
    finally { console.warn = warn; }
    // The module is on, and attached nothing: no point, no lifetime.
    const held = kernelOf(agent).describe();
    assert.match(held, /^training\s+on$/m);
    assert.equal(held.split('# Lifetimes')[1].includes('training'), false);
    assert.equal(warnings.length, 1);
});
