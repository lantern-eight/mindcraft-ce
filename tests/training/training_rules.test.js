// SPDX-License-Identifier: CC0-1.0
// Training traces: which endpoints' replies may be used to train a model, and how an address is labelled.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hostOf, labelAddress, ruleProblem, trainingUseOf } from '../../src/agent/training/index.js';

const model = (prefix, fields = {}) => Object.assign(new (class { static prefix = prefix; })(), fields);

test('an address is a known provider\'s hostname, local, or custom, and never anything else', () => {
    assert.equal(labelAddress('https://openrouter.ai/api/v1'), 'openrouter.ai');
    for (const local of ['http://localhost:1234/v1', 'http://127.0.0.1:11434', 'http://0.0.0.0:8000/v1', 'http://[::1]:8080',
        'http://192.168.7.20:11434', 'http://10.1.2.3:1', 'http://172.20.0.5:1', 'http://gpu-box:8000', 'http://gpu-box.local:8000'])
        assert.equal(labelAddress(local), 'local', local);
    // A public address that is no known provider's is somebody's own server: its name stays out of the trace.
    assert.equal(labelAddress('https://models.example.org/v1'), 'custom');
    assert.equal(labelAddress('http://172.32.0.5:1'), 'custom');
    assert.equal(labelAddress('not an address'), 'custom');
    // An IPv6 address is local only in the ranges kept for that.
    for (const local of ['http://[fe80::1]:8000', 'http://[fd12:3456::1]:8000']) assert.equal(labelAddress(local), 'local', local);
    assert.equal(labelAddress('http://[2001:db8::1]:8000'), 'custom');
});

test('a model\'s address is the one it was made with, or else its provider\'s own', () => {
    assert.equal(hostOf(model('ollama', { url: 'http://127.0.0.1:11434' })), 'local');
    assert.equal(hostOf(model('openai', { openai: { baseURL: 'https://api.openai.com/v1' } })), 'api.openai.com');
    assert.equal(hostOf(model('openai', { url: 'http://localhost:8080/v1', openai: { baseURL: 'http://localhost:8080/v1' } })), 'local');
    assert.equal(hostOf(model('anthropic')), 'api.anthropic.com');
    assert.equal(hostOf(model('google')), 'generativelanguage.googleapis.com');
    assert.equal(hostOf(model('hyperbolic', { apiUrl: 'https://models.example.org/v1/chat/completions' })), 'custom');
    assert.equal(hostOf(model('made-up')), 'custom');
    // A provider that takes no address still keeps the one a profile gave. Its requests go to the provider.
    assert.equal(hostOf(model('groq', { url: 'http://192.168.7.20:8000' })), 'api.groq.com');
    assert.equal(hostOf(model('cerebras', { url: 'http://localhost:1', client: { baseURL: 'https://api.cerebras.ai' } })), 'api.cerebras.ai');
    assert.equal(hostOf(model('huggingface', { url: 'http://localhost:1' })), 'router.huggingface.co');
    assert.equal(hostOf(model('replicate', { url: 'http://localhost:1' })), 'api.replicate.com');
    assert.equal(hostOf(null), 'custom');
});

test('an endpoint no rule names is unknown: nothing is allowed until someone says so', () => {
    assert.deepEqual(trainingUseOf({ provider: 'ollama', model: 'open-model', host: 'local' }), { trainingUse: 'unknown', rule: null });
    assert.deepEqual(trainingUseOf({ provider: 'openrouter', model: 'some-lab/open-model', host: 'openrouter.ai' }), { trainingUse: 'unknown', rule: null });
});

test('the built-in rules name the providers whose terms restrict training on their output', () => {
    assert.equal(trainingUseOf({ provider: 'openai', model: 'gpt-x', host: 'api.openai.com' }).trainingUse, 'not_allowed');
    assert.equal(trainingUseOf({ provider: 'anthropic', model: 'claude-x', host: 'api.anthropic.com' }).rule, 'anthropic-terms');
    assert.equal(trainingUseOf({ provider: 'google', model: 'gemini-x', host: 'generativelanguage.googleapis.com' }).trainingUse, 'not_allowed');
    // The same companies' models through a router.
    assert.equal(trainingUseOf({ provider: 'openrouter', model: 'anthropic/claude-x', host: 'openrouter.ai' }).rule, 'anthropic-terms');
    assert.equal(trainingUseOf({ provider: 'openrouter', model: 'OpenAI/gpt-x', host: 'openrouter.ai' }).trainingUse, 'not_allowed');
    // The openai api pointed at a local server is another endpoint, and no rule of these names it.
    assert.equal(trainingUseOf({ provider: 'openai', model: 'open-model', host: 'local' }).trainingUse, 'unknown');
});

test('the built-in rules leave the makers\' open-weight models unknown, on whoever\'s host', () => {
    const use = (provider, model, host) => trainingUseOf({ provider, model, host }).trainingUse;
    for (const model of ['openai/gpt-oss-120b', 'openai/gpt-oss-20b-Turbo', 'google/gemma-4-31B-it', 'google/medgemma-27b-it'])
        assert.equal(use('deepinfra', model, 'api.deepinfra.com'), 'unknown', model);
    for (const model of ['openai/gpt-x', 'google/gemini-x', 'anthropic/claude-x'])
        assert.equal(use('deepinfra', model, 'api.deepinfra.com'), 'not_allowed', model);
    // Google's own API has its terms whichever model it serves.
    assert.equal(use('google', 'gemma-4-31b-it', 'generativelanguage.googleapis.com'), 'not_allowed');
});

test('the user\'s rules are asked first, and every field a rule gives must match', () => {
    const rules = [
        { rule: 'my-local-models', provider: 'ollama', host: 'local', model: 'open-*', trainingUse: 'allowed' },
        { rule: 'my-override', provider: 'openai', trainingUse: 'allowed' },
        { rule: 'no fields', trainingUse: 'allowed' },
        { rule: 'bad use', provider: 'vllm', trainingUse: 'yes' },
        null,
    ];
    assert.deepEqual(trainingUseOf({ provider: 'ollama', model: 'open-model:9b', host: 'local' }, rules), { trainingUse: 'allowed', rule: 'my-local-models' });
    assert.equal(trainingUseOf({ provider: 'ollama', model: 'other-model', host: 'local' }, rules).trainingUse, 'unknown');
    assert.equal(trainingUseOf({ provider: 'ollama', model: 'open-model', host: 'custom' }, rules).trainingUse, 'unknown');
    assert.equal(trainingUseOf({ provider: 'openai', model: 'gpt-x', host: 'api.openai.com' }, rules).rule, 'my-override');
    // A rule that names nothing, or gives no real answer, is passed over.
    assert.equal(trainingUseOf({ provider: 'vllm', model: 'm', host: 'local' }, rules).trainingUse, 'unknown');
    assert.equal(trainingUseOf({ provider: 'vllm', model: 'm', host: 'local' }, 'not a list').trainingUse, 'unknown');
});

test('a rule that can\'t be used says what is wrong with it', () => {
    assert.equal(ruleProblem({ rule: 'mine', model: 'open-*', trainingUse: 'allowed' }), null);
    assert.equal(ruleProblem({ host: 'local', trainingUse: 'not_allowed' }), null, 'a rule needs no name');
    assert.match(ruleProblem({ model: 'open-*', trainingUse: 'allow' }), /trainingUse is "allow"/);
    assert.match(ruleProblem({ model: 'open-*' }), /trainingUse is undefined/);
    assert.match(ruleProblem({ rule: 'mine', trainingUse: 'allowed' }), /names no provider, host or model/);
    assert.match(ruleProblem({ provider: 7, model: 'open-*', trainingUse: 'allowed' }), /provider is not text/);
    for (const none of [null, 'allowed', []]) assert.match(ruleProblem(none), /not an object/);
});
