// SPDX-License-Identifier: CC0-1.0
// What the agent asks of models, as points a module stands round (src/models/points.js): each request a model is
// sent (MODEL_CALL), what the usage meter counts of each answer (MODEL_USAGE), and each typed decision (DECISION).
import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { EventEmitter } from 'node:events';
import { Prompter } from '../src/models/prompter.js';
import { UsageMeter } from '../src/models/usage.js';
import { DecisionService } from '../src/agent/decisions.js';
import { setSettings } from '../src/agent/settings.js';
import { DECISION, MODEL_CALL, MODEL_USAGE } from '../src/models/points.js';
import { attach } from './helpers/attach.js';

// A model whose every answer is scripted, and that reports its token counts as a provider does.
class Scripted {
    static prefix = 'scripted';
    constructor() { this.model_name = 'scripted-1'; this.params = { temperature: 0.2 }; }
    async sendToolRequest(history) {
        const response = ['<think>hm</think>Hello.', [{ id: 't1', name: 'stats', arguments: {} }]];
        response.usage = { prompt_tokens: 10, completion_tokens: 2 };
        this.history = history;
        return response;
    }
    async sendRequest() { return 'A plain answer.'; }
    // A picture request that sends a plain one of its own, as some providers do.
    async sendVisionRequest(turns, system) { return await this.sendRequest(turns, system); }
}

function agentWithBot() {
    return { name: 'TestBot', bot: Object.assign(new EventEmitter(), { modes: { behavior_log: '' }, entity: { position: { x: 0, y: 64, z: 0 } }, inventory: { items: () => [] } }) };
}

test('a native tool request runs MODEL_CALL once, with the request as the model is given it, and answers the raw reply', async t => {
    t.after(() => setSettings({}));
    setSettings({ base_profile: 'assistant', num_examples: 0, blocked_actions: [] });
    const agent = agentWithBot();
    const prompter = new Prompter(agent, { name: 'TestBot', model: 'ollama/test', cooldown: 0 });
    agent.prompter = prompter;
    prompter.replaceStrings = async part => `${part} read`;
    const model = new Scripted();
    const seen = [];
    attach(agent, ctx => ctx.intercept(MODEL_CALL, 'record', async (next, request, send) => {
        seen.push(request);
        const answer = await next(request, send);
        seen.push(answer);
        return answer;
    }));
    const messages = [{ role: 'user', content: 'Player: hi' }];
    const tools = [{ type: 'function', function: { name: 'stats', description: '', parameters: { type: 'object', properties: {} } } }];
    const [text, calls] = await prompter.requestTools(messages, 'System.', tools, null, model, 'task', { fresh: ['$STATS'] });

    assert.equal(text, 'Hello.', 'the caller gets the reply without its thinking');
    assert.deepEqual(calls.map(call => call.name), ['stats']);
    assert.equal(seen.length, 2);
    const [request, answer] = seen;
    assert.equal(answer[0], '<think>hm</think>Hello.', 'MODEL_CALL answers the reply as it came back');
    assert.deepEqual([request.role, request.kind, request.model, request.system, request.tools], ['task', 'tools', model, 'System.', tools]);
    assert.equal(request.messages, messages);
    assert.equal(request.sent.length, 2, 'the fresh block is after the conversation');
    // What each part of the fresh block read: the ones asked for, with the bot's state the tool path always sends.
    assert.equal(request.fresh.$STATS, '$STATS read');
    assert.equal(request.fresh.$INVENTORY, '$INVENTORY read');
    assert.match(request.sent[1].content, /\$STATS read/);
    assert.deepEqual(request.prepared.history, request.sent, 'the conversation the provider is given');
    assert.notEqual(request.prepared.history, request.sent, 'a copy of it');
    assert.deepEqual([request.prepared.model, request.prepared.params], ['scripted-1', { temperature: 0.2 }]);
    assert.deepEqual(model.history, request.prepared.history);
    assert.ok(request.signal instanceof AbortSignal);
});

test('a plain completion goes through MODEL_CALL under the role it runs in, once, however the provider sends it', async () => {
    const agent = agentWithBot();
    const meter = new UsageMeter({}, { agent });
    const model = meter.instrument(new Scripted());
    const seen = [];
    attach(agent, ctx => ctx.observe(MODEL_CALL, ({ args: [request], result }) => seen.push([request.role, request.kind, request.system, request.image, result])));
    assert.equal(await meter.run('summary', () => model.sendRequest([], 'Summarize.')), 'A plain answer.');
    const picture = Buffer.from([1, 2, 3]);
    // The picture request's own plain request is part of it, not a request of its own.
    assert.equal(await meter.run('vision', () => model.sendVisionRequest([], 'Describe.', picture)), 'A plain answer.');
    assert.equal(await model.sendRequest([], 'No role.'), 'A plain answer.');
    assert.deepEqual(seen, [['summary', 'text', 'Summarize.', null, 'A plain answer.'], ['vision', 'text', 'Describe.', picture, 'A plain answer.'],
        ['text', 'text', 'No role.', null, 'A plain answer.']]);
});

test('MODEL_USAGE tells what was counted of an answer, inside the request it belongs to', async () => {
    const agent = agentWithBot();
    const meter = new UsageMeter({}, { agent });
    const model = meter.instrument(new Scripted());
    const inCall = new AsyncLocalStorage();
    const counted = [];
    attach(agent, ctx => {
        ctx.intercept(MODEL_CALL, 'record', (next, request, send) => inCall.run(request.system, () => next(request, send)));
        ctx.observe(MODEL_USAGE, ({ args: [, role], result }) => counted.push([inCall.getStore() ?? null, role, result.input, result.output]));
    });
    await meter.run('summary', () => model.sendRequest([], 'Summarize.'));
    assert.deepEqual(counted, [['Summarize.', 'summary', 0, 0]]);
    meter.record({ usage: { prompt_tokens: 4, completion_tokens: 1 } }, 'decisions');
    assert.deepEqual(counted.at(-1), [null, 'decisions', 4, 1], 'and outside any request, it is told all the same');
    assert.equal(meter.snapshot().calls, 2, 'the meter counts as it did');
});

test('a typed decision runs DECISION with what is asked, and answers the answers', async () => {
    const agent = agentWithBot();
    const fetcher = async () => ({ ok: true, json: async () => ({ answers: { status: { choice: 'done', confidence: 0.9 } } }) });
    agent.decisions = new DecisionService(agent, { enabled: true, provider: 'typesafe', api_key: 'fixture-key' }, { fetcher });
    const seen = [];
    attach(agent, ctx => ctx.intercept(DECISION, 'record', async (next, purpose, state, questions, ask) => {
        const answers = await next(purpose, state, questions, ask);
        seen.push([purpose, state.objective, Object.keys(questions), answers]);
        return answers;
    }));
    assert.equal(await agent.decisions.taskStatus('Collect logs', []), 'done');
    assert.deepEqual(seen, [['task_status', 'Collect logs', ['status'], { status: { choice: 'done', confidence: 0.9 } }]]);

    // A service that is off asks nothing, and nothing is run.
    const off = new DecisionService(agent, {}, { fetcher });
    assert.equal(await off.ask('task_status', {}, {}), null);
    assert.equal(seen.length, 1);
});
