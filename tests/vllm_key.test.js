// SPDX-License-Identifier: CC0-1.0
// The vLLM provider: a model served on one's own computer asks for no key, and the provider must start
// without one, whatever keys the environment holds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VLLM } from '../src/models/vllm.js';

test('the vLLM provider starts with no API key anywhere', t => {
    const kept = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    t.after(() => { if (kept !== undefined) process.env.OPENAI_API_KEY = kept; });
    const model = new VLLM('some-model', 'http://127.0.0.1:1/v1');
    assert.equal(model.vllm.baseURL, 'http://127.0.0.1:1/v1');
});

test('the vLLM provider does not send another provider\'s key to its server', t => {
    const kept = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = 'sk-a-key-for-somewhere-else';
    t.after(() => { if (kept === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = kept; });
    const model = new VLLM('some-model', 'http://127.0.0.1:1/v1');
    assert.notEqual(model.vllm.apiKey, 'sk-a-key-for-somewhere-else');
});
