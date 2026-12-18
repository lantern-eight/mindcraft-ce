// SPDX-License-Identifier: CC0-1.0
// Training traces: what the recorder writes to a run's folder, and what it never does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { TraceRecorder, SCHEMA, runId, scrubber, withoutSecretFields, readRun, readLines, listRuns,
    appendLabel, writeScenario } from '../../src/agent/training/index.js';
import { tempDir } from '../helpers/temp_dir.js';

const SECRET_KEY = 'sk-test-0123456789abcdef';

function open(options = {}) {
    const root = tempDir('training-recorder-');
    const warnings = [];
    const recorder = new TraceRecorder({ root, botName: 'TestBot', warn: message => warnings.push(message), ...options });
    assert.equal(recorder.open({ mode: { brain: true } }), true);
    return { root, recorder, warnings };
}

test('a run ID is the UTC start time and four hex digits, so folders sort by start', () => {
    assert.equal(runId(Date.UTC(2026, 11, 16, 19, 25, 47), 'a1b2'), '20261216-192547-a1b2');
    assert.match(runId(), /^\d{8}-\d{6}-[0-9a-f]{4}$/);
});

test('a run is a folder with a manifest, and each record is one whole line added to its log', () => {
    const { root, recorder } = open();
    assert.equal(recorder.event('run_start'), 1);
    assert.equal(recorder.event('chat_in', { from: 'Player', text: 'hello' }), 2);
    recorder.call({ callId: recorder.nextCallId(), role: 'task', status: 'ok' });
    recorder.call({ callId: recorder.nextCallId(), role: 'task', status: 'ok' });
    recorder.decision({ callId: recorder.nextDecisionId(), purpose: 'task_status' });

    const run = readRun(recorder.dir);
    assert.deepEqual(listRuns(root), [recorder.dir]);
    assert.equal(run.manifest.schema, SCHEMA);
    assert.equal(run.manifest.botName, 'TestBot');
    assert.equal(run.manifest.runId, recorder.id);
    assert.deepEqual(run.manifest.mode, { brain: true });
    assert.equal(run.manifest.endedAt, undefined, 'a run that has not ended has no end time');
    assert.deepEqual(run.events.map(e => [e.seq, e.type]), [[1, 'run_start'], [2, 'chat_in']]);
    assert.deepEqual(run.calls.map(c => c.callId), ['c1', 'c2']);
    assert.deepEqual(run.decisions.map(d => d.callId), ['d1']);

    // A later record leaves every earlier line as it was.
    const before = readFileSync(path.join(recorder.dir, 'events.jsonl'), 'utf8');
    recorder.event('death', { message: 'TestBot fell' });
    const after = readFileSync(path.join(recorder.dir, 'events.jsonl'), 'utf8');
    assert.ok(after.startsWith(before));
    assert.equal(after.slice(before.length).trim().split('\n').length, 1);

    recorder.end('done');
    const ended = readRun(recorder.dir);
    assert.equal(ended.events.at(-1).type, 'run_end');
    assert.equal(ended.events.at(-1).reason, 'done');
    assert.ok(ended.manifest.endedAt);
    assert.deepEqual([ended.manifest.calls, ended.manifest.decisions, ended.manifest.events], [2, 1, 4]);
    assert.ok(ended.manifest.bytes > 0);
    // Nothing is recorded once the run has ended.
    recorder.event('chat_in', { text: 'late' });
    assert.equal(readRun(recorder.dir).events.length, 4);
});

test('a blob is stored once under the hash of its bytes, and read back by that name', () => {
    const { recorder } = open();
    const first = recorder.blob('You are a helpful bot.', 'txt');
    const again = recorder.blob('You are a helpful bot.', 'txt');
    const tools = recorder.blob([{ type: 'function', function: { name: 'stats' } }]);
    const picture = recorder.blob(Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'png');
    assert.equal(first, again);
    assert.match(first, /^[0-9a-f]{64}\.txt$/);
    assert.match(tools, /^[0-9a-f]{64}\.json$/);
    assert.equal(readdirSync(path.join(recorder.dir, 'blobs')).length, 3);
    const run = readRun(recorder.dir);
    assert.equal(run.text(first), 'You are a helpful bot.');
    assert.equal(run.json(tools)[0].function.name, 'stats');
    assert.deepEqual([...run.blob(picture)], [0x89, 0x50, 0x4e, 0x47]);
    assert.equal(run.blob('../manifest.json'), null, 'a blob name is never a path');
});

test('an API key never reaches the disk: not in a line, a blob or the manifest', () => {
    const quoted = 'pass"word\\with-escapes';
    const { recorder } = open({ secrets: [SECRET_KEY, quoted, 'short'] });
    recorder.event('chat_in', { text: `my key is ${SECRET_KEY}`, other: quoted, word: 'short' });
    recorder.call({ callId: recorder.nextCallId(), messages: [{ role: 'user', content: `Bearer ${SECRET_KEY}` }] });
    const blob = recorder.blob(`Authorization: ${SECRET_KEY}`, 'txt');
    recorder.blob({ header: SECRET_KEY });
    recorder.update({ note: SECRET_KEY });
    recorder.end();
    const everything = [];
    const walk = dir => { for (const entry of readdirSync(dir, { withFileTypes: true }))
        entry.isDirectory() ? walk(path.join(dir, entry.name)) : everything.push(readFileSync(path.join(dir, entry.name), 'utf8')); };
    walk(recorder.dir);
    for (const text of everything) {
        assert.ok(!text.includes(SECRET_KEY));
        assert.ok(!text.includes('with-escapes'));
    }
    const run = readRun(recorder.dir);
    assert.equal(run.events[0].text, 'my key is [secret]');
    assert.equal(run.events[0].other, '[secret]');
    assert.equal(run.events[0].word, 'short', 'a value too short to be a key is left alone');
    assert.equal(run.text(blob), 'Authorization: [secret]');
    assert.equal(scrubber([])('unchanged'), 'unchanged');
});

test('a settings snapshot keeps its shape and loses every credential field', () => {
    const snapshot = withoutSecretFields({ host: 'example', decisions: { api_key: 'abc', provider: 'openrouter' },
        models: [{ model: 'x', params: { apiKey: 'def', temperature: 0.2 } }], auth_token: 'ghi', password: '' });
    assert.deepEqual(snapshot, { host: 'example', decisions: { api_key: '[secret]', provider: 'openrouter' },
        models: [{ model: 'x', params: { apiKey: '[secret]', temperature: 0.2 } }], auth_token: '[secret]', password: '' });
    // A list or a group under a credential's name goes whole, a number under one is a setting, and a login
    // inside an address goes under any name.
    assert.deepEqual(withoutSecretFields({ api_keys: ['abc', 'def'], tokens: { main: 'ghi' }, max_tokens: 400, use_key: true,
        url: 'https://someone:hunter2@models.example.org/v1', plain: 'http://localhost:1234/v1' }),
    { api_keys: '[secret]', tokens: '[secret]', max_tokens: 400, use_key: true,
        url: 'https://[secret]@models.example.org/v1', plain: 'http://localhost:1234/v1' });
});

test('a run is usable for training only while every endpoint that made a call allows it', () => {
    const { recorder } = open();
    assert.equal(readRun(recorder.dir).manifest.trainingUse, 'not_allowed', 'a run with no calls teaches nothing');
    const local = { role: 'task', provider: 'ollama', model: 'open-model', host: 'local', trainingUse: 'allowed', rule: 'mine' };
    recorder.endpoint(local);
    recorder.endpoint({ ...local });
    assert.equal(readRun(recorder.dir).manifest.trainingUse, 'allowed');
    assert.equal(readRun(recorder.dir).manifest.endpoints.length, 1, 'an endpoint is listed once');
    recorder.endpoint({ role: 'vision', provider: 'other', model: 'm', host: 'custom', trainingUse: 'unknown', rule: null });
    const manifest = readRun(recorder.dir).manifest;
    assert.equal(manifest.trainingUse, 'not_allowed', 'an endpoint no rule names counts as not allowed');
    assert.equal(manifest.endpoints.length, 2);
    recorder.player('Player');
    recorder.player('Player');
    assert.deepEqual(readRun(recorder.dir).manifest.players, ['Player']);
});

test('a run stops growing at its size cap and says so', () => {
    const { recorder, warnings } = open({ maxRunMb: 0.001 }); // about a kilobyte
    let written = 0;
    for (let i = 0; i < 50; i++) { recorder.event('chat_in', { text: 'x'.repeat(100) }); if (recorder.recording) written++; }
    assert.ok(written > 0 && written < 50);
    assert.equal(recorder.recording, false);
    const run = readRun(recorder.dir);
    assert.equal(run.manifest.truncated, true);
    assert.equal(run.events.length, written);
    assert.equal(warnings.length, 1);
    assert.equal(recorder.blob('more'), null);
    recorder.end('after the cap');
    assert.ok(readRun(recorder.dir).manifest.endedAt, 'a capped run still records when it ended');
});

test('a write that fails warns once and stops recording, and nothing is thrown', () => {
    const root = tempDir('training-recorder-');
    writeFileSync(path.join(root, 'in-the-way'), 'a file where the run folder must go');
    const warnings = [];
    const recorder = new TraceRecorder({ root: path.join(root, 'in-the-way'), botName: 'TestBot', warn: message => warnings.push(message) });
    assert.equal(recorder.open(), false);
    recorder.event('chat_in', { text: 'hello' });
    recorder.call({ callId: recorder.nextCallId() });
    assert.equal(recorder.blob('text'), null);
    recorder.endpoint({ role: 'task', provider: 'p', model: 'm', host: 'local', trainingUse: 'allowed', rule: 'r' });
    recorder.end('done');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /recording stopped/);
});

test('a reader skips the line a dying process left cut off', () => {
    const { recorder } = open();
    recorder.event('chat_in', { text: 'whole' });
    appendFileSync(path.join(recorder.dir, 'events.jsonl'), '{"seq":2,"ts":1,"type":"chat_in","text":"cut o');
    assert.deepEqual(readLines(path.join(recorder.dir, 'events.jsonl')).map(e => e.text), ['whole']);
    assert.deepEqual(readLines(path.join(recorder.dir, 'missing.jsonl')), []);
});

test('ratings and a scenario verdict are added beside the agent\'s own files', () => {
    const { recorder } = open();
    appendLabel(recorder.dir, { target: { callId: 'c1' }, rating: 'up', ts: 5 });
    appendLabel(recorder.dir, { target: { run: true }, rating: 4, note: 'good run', by: 'judge:some-model', ts: 6 });
    assert.throws(() => appendLabel(recorder.dir, { target: {}, rating: 'up' }));
    assert.throws(() => appendLabel(recorder.dir, { target: { callId: 'c1' }, rating: 'great' }));
    writeScenario(recorder.dir, { scenarioId: 'collect-logs', playId: 'r1', seed: 7, verdict: 'pass',
        checks: [{ name: 'has 3 oak_log', passed: true }] });
    assert.throws(() => writeScenario(recorder.dir, { scenarioId: 'x', verdict: 'maybe' }));
    const run = readRun(recorder.dir);
    assert.deepEqual(run.labels, [{ ts: 5, target: { callId: 'c1' }, rating: 'up', by: 'human' },
        { ts: 6, target: { run: true }, rating: 4, note: 'good run', by: 'judge:some-model' }]);
    assert.equal(run.scenario.verdict, 'pass');
    assert.equal(run.scenario.schema, SCHEMA);
    assert.ok(existsSync(path.join(recorder.dir, 'scenario.json')));
});
