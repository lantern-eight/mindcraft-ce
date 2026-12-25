// SPDX-License-Identifier: CC0-1.0
// What a request costs is counted whichever way it is made, and nothing about the counting can stop the next one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { UsageMeter } from '../src/models/usage.js';
import { DecisionService } from '../src/agent/decisions.js';
import { GPT } from '../src/models/gpt.js';
import { Mistral } from '../src/models/mistral.js';
import { sendToolRequest } from '../src/models/_tool_request.js';
import { completion, openaiModel } from './helpers/model_stub.js';
import { tempDir } from './helpers/temp_dir.js';

test.before(() => { for (const key of ['OPENAI_API_KEY', 'MISTRAL_API_KEY']) process.env[key] ??= 'test-key-not-used'; });
const RATES = { input_per_million: 1000, output_per_million: 1000 };

test('a usage file that can\'t be written loses no reply', async t => {
    const warned = t.mock.method(console, 'warn', () => {});
    // A file stands where the folder would go.
    const inTheWay = path.join(tempDir('usage-file-'), 'bots');
    writeFileSync(inTheWay, '');
    const meter = new UsageMeter({}, { file: path.join(inTheWay, 'usage.json') });
    const model = meter.instrument(openaiModel('m', [completion('one'), completion('two')]));
    assert.equal((await model.openai.chat.completions.create({})).choices[0].message.content, 'one');
    assert.equal((await model.openai.chat.completions.create({})).choices[0].message.content, 'two');
    assert.deepEqual([meter.calls, warned.mock.callCount()], [2, 1]);
});

test('an answer that is only an error has no price to be missed, and says what it is', async () => {
    const meter = new UsageMeter({ usd_per_session: 1, tokens_per_hour: 100 });
    const busy = { error: { code: 429, message: 'Rate limited upstream' } };
    const model = meter.instrument(openaiModel('m', [busy, { choices: [{ finish_reason: 'error', error: { code: 502, message: 'The host went away' }, message: { content: '' } }] }]));
    const send = () => sendToolRequest(model, [{ role: 'user', content: 'hi' }], 'System.');
    await assert.rejects(send(), error => /Rate limited upstream/.test(error.message) && error.status === 429);
    assert.doesNotThrow(() => meter.assertAvailable());
    await assert.rejects(send(), error => /The host went away/.test(error.message) && error.status === 502);
    assert.doesNotThrow(() => meter.assertAvailable());
});

test('a call a host could not read was written by the model, so it is not free', async () => {
    const meter = new UsageMeter({ usd_per_session: 10 });
    const refused = Object.assign(new Error('400'), { status: 400, error: { error: { code: 'tool_use_failed' } } });
    const model = meter.instrument(openaiModel('m', [completion('hi'), refused]), RATES);
    await model.openai.chat.completions.create({});
    await assert.rejects(model.openai.chat.completions.create({}));
    assert.equal(meter.sessionCost.toFixed(3), '0.030');
});

test('OpenAI\'s and Mistral\'s text requests give their counts', async t => {
    t.mock.method(console, 'log', () => {});
    const meter = new UsageMeter();
    const gpt = new GPT('gpt-test');
    gpt.openai = { responses: { create: () => Promise.resolve({ output_text: 'hi', usage: { input_tokens: 100, input_tokens_details: { cached_tokens: 40 }, output_tokens: 7 } }) } };
    assert.equal(await meter.run('summary', () => meter.instrument(gpt).sendRequest([{ role: 'user', content: 'hi' }], 'System.')), 'hi');
    const mistral = new Mistral('mistral-test');
    mistral.client.chat.complete = () => Promise.resolve({ choices: [{ message: { content: 'hello' } }], usage: { promptTokens: 30, completionTokens: 3, totalTokens: 33 } });
    assert.equal(await meter.run('conversation', () => meter.instrument(mistral).sendRequest([{ role: 'user', content: 'hi' }], 'System.')), 'hello');
    const { roles, unmetered_calls } = meter.snapshot();
    assert.deepEqual([roles.summary.input, roles.summary.cached, roles.summary.output, roles.conversation.input, roles.conversation.output, unmetered_calls], [100, 40, 7, 30, 3, 0]);
});

test('embeddings are counted, stop at a limit, and never leave one unmeasurable', async () => {
    const meter = new UsageMeter({ tokens_per_hour: 100, usd_per_session: 1 });
    const counted = { openai: { embeddings: { create: () => Promise.resolve({ data: [], usage: { prompt_tokens: 60, total_tokens: 60 } }) } } };
    const uncounted = { genAI: { models: { embedContent: () => Promise.resolve({ embeddings: [] }) } } };
    meter.instrumentEmbedding(counted);
    meter.instrumentEmbedding(uncounted);
    assert.equal(meter.instrumentEmbedding(null), null);
    await uncounted.genAI.models.embedContent({});
    await counted.openai.embeddings.create({});
    assert.equal(meter.snapshot().roles.embedding.input, 60);
    assert.deepEqual([meter.snapshot().unmetered_calls, meter.snapshot().unpriced_calls, meter.snapshot().state], [0, 0, 'ok']);
    await counted.openai.embeddings.create({});
    await assert.rejects(counted.openai.embeddings.create({}), { code: 'budget_exhausted' });
});

test('a typed decision is charged for though its answer can\'t be read, and one that failed is an estimate', async t => {
    t.mock.method(console, 'warn', () => {});
    const meter = new UsageMeter({ usd_per_session: 10 }), questions = { status: { type: 'choice', instructions: 'Done?', options: { done: 'Yes' } } };
    const answers = [{ ok: true, json: () => Promise.resolve({ usage: { input_tokens: 10, output_tokens: 0, cost: 0.5 } }) }, new Error('The operation timed out'), { ok: false, status: 429 }, { ok: false, status: 500 }];
    const service = new DecisionService({ prompter: { usage: meter } }, { enabled: true, provider: 'typesafe', api_key: 'fixture' }, { fetcher: () => { const next = answers.shift(); return next instanceof Error ? Promise.reject(next) : Promise.resolve(next); } });
    const costs = [];
    for (let i = 0; i < 4; i++) { assert.equal(await service.ask('task_status', {}, questions), null); costs.push(meter.sessionCost); }
    assert.deepEqual(costs, [0.5, 1, 1, 1.5], 'a request turned away is free');
    assert.equal(meter.snapshot().roles.decisions.calls, 4);
    meter.sessionCost = 10;
    await service.ask('task_status', {}, questions);
    assert.equal(meter.calls, 4, 'one the limit held back was not made');
});
