// SPDX-License-Identifier: CC0-1.0
// The gym's verdicts, the numbers it reads from a run's trace, and its table.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BRAIN_DISCONNECTED } from '../src/models/failure_replies.js';
import { verdictOf, unansweredBy, summarizeTrace, ruledOut, withoutWords, scoreRound, roundTable } from './helpers/gym_report.js';

test('a run passes only when every check passed, and a broken harness is neither a pass nor a fail', () => {
    const yes = { name: 'has 3 oak_log', passed: true }, no = { name: 'said so', passed: false };
    assert.deepEqual(verdictOf([yes]), { verdict: 'pass', reason: '' });
    assert.deepEqual(verdictOf([yes, no]), { verdict: 'fail', reason: 'said so' });
    assert.deepEqual(verdictOf([yes, no], { timedOut: true }), { verdict: 'fail', reason: 'out of time: said so' });
    assert.deepEqual(verdictOf([]), { verdict: 'fail', reason: 'no checks' }, 'a scenario that checks nothing proves nothing');
    assert.deepEqual(verdictOf([yes], { error: new Error('the server stopped') }), { verdict: 'error', reason: 'the server stopped' });
});

test('a run the model\'s host left unanswered is an error, unless it passed all the same', () => {
    const ok = { status: 'ok' }, busy = { status: 'error', error: '429 Model busy, retry later' };
    assert.equal(unansweredBy({ calls: [ok, ok] }), null);
    assert.equal(unansweredBy({ calls: [ok, busy, ok] }), null, 'a request that failed on the way is the agent\'s to get over');
    assert.equal(unansweredBy({ calls: [busy] }), "the model's host did not answer: error, 429 Model busy, retry later");
    assert.equal(unansweredBy({ calls: [ok, { status: 'timeout' }] }), "the model's host did not answer: timeout");
    assert.equal(unansweredBy({ calls: [] }), "the model's host did not answer: no request was made");
    assert.equal(unansweredBy(null), "the model's host did not answer: no request was made");
    const yes = { name: 'has 3 oak_log', passed: true }, no = { name: 'said so', passed: false };
    const unanswered = unansweredBy({ calls: [busy] });
    assert.deepEqual(verdictOf([no], { timedOut: true, unanswered }), { verdict: 'error', reason: unanswered });
    assert.deepEqual(verdictOf([yes], { unanswered }), { verdict: 'pass', reason: '' });
    assert.deepEqual(verdictOf([no], { timedOut: true, unanswered: null }), { verdict: 'fail', reason: 'out of time: said so' });
});

test('a request the agent dropped, or an answer that was no use, is not the host\'s silence', () => {
    const ok = { status: 'ok' }, busy = { status: 'error', error: '429 Model busy, retry later' };
    const dropped = { status: 'cancelled', error: 'Request cancelled' };
    const cutOff = { status: 'error', error: 'Tool response was truncated; increase the output token limit', usage: { completionTokens: 4096 } };
    assert.equal(unansweredBy({ calls: [ok, dropped] }), null);
    assert.equal(unansweredBy({ calls: [ok, busy, dropped] }), "the model's host did not answer: error, 429 Model busy, retry later");
    assert.equal(unansweredBy({ calls: [dropped] }), "the model's host did not answer: cancelled, Request cancelled");
    assert.equal(unansweredBy({ calls: [ok, cutOff] }), null);
    assert.equal(unansweredBy({ calls: [cutOff] }), null, 'the model was heard from');
    assert.match(unansweredBy({ calls: [{ status: 'error', error: 'Provider returned an empty completion', usage: { promptTokens: 900, completionTokens: 0 } }] }),
        /did not answer: error, Provider returned an empty completion/, 'nothing written is nothing answered');
    // What a provider answers in chat when its request failed, which the trace holds as the reply.
    assert.equal(unansweredBy({ calls: [ok, { status: 'ok', reply: { content: BRAIN_DISCONNECTED } }] }), `the model's host did not answer: error, ${BRAIN_DISCONNECTED}`);
});

test('a run\'s numbers come from its trace', () => {
    const trace = {
        calls: [
            { role: 'brain', status: 'ok', latencyMs: 900, usage: { promptTokens: 1000, completionTokens: 50, cacheWriteTokens: 800, costUsd: 0.002 } },
            { role: 'task', status: 'ok', latencyMs: 300, usage: { promptTokens: 2000, completionTokens: 30, cachedTokens: 1500, costUsd: 0.003 } },
            { role: 'task', status: 'ok', latencyMs: 500, usage: { promptTokens: 2100, completionTokens: 20, cachedTokens: 2000, cacheWriteTokens: 60, costUsd: null } },
            { role: 'task', status: 'timeout', latencyMs: 120000 },
        ],
        events: [
            { type: 'tool_end', name: 'craftRecipe', status: 'failed', text: 'You do not have the resources.' },
            { type: 'tool_end', name: 'collectBlocks', status: 'blocked', text: `No reachable oak_log found nearby.${' More.'.repeat(60)}` },
            { type: 'tool_end', name: 'say', status: 'ok', text: 'Message delivered.' }, { type: 'reply_dropped' },
            { type: 'directive_end', outcome: 'done' },
        ],
    };
    const { toolTroubles, ...numbers } = summarizeTrace(trace);
    assert.deepEqual(numbers, {
        calls: 4, byRole: { brain: 1, task: 3 }, failedCalls: 1, promptTokens: 5100, cachedTokens: 3500, cacheWriteTokens: 860,
        completionTokens: 100, costUsd: 0.005, medianLatencyMs: 500, slowLatencyMs: 900,
        toolCalls: 3, failedTools: 1, droppedReplies: 1, directives: ['done'],
    });
    assert.equal(toolTroubles.length, 2, 'a tool that did what was asked is no trouble');
    assert.equal(toolTroubles[0], 'craftRecipe (failed): You do not have the resources.');
    assert.match(toolTroubles[1], /^collectBlocks \(blocked\): No reachable oak_log found nearby\./);
    assert.equal(toolTroubles[1].length, 'collectBlocks (blocked): '.length + 200, 'only the start of a long answer');
    const empty = summarizeTrace({ calls: [], events: [] });
    assert.equal(empty.costUsd, null, 'no reported cost is not a cost of nothing');
    assert.equal(empty.medianLatencyMs, null);
    assert.equal(empty.slowLatencyMs, null);
    assert.equal(summarizeTrace(null).calls, 0);
    const ten = { calls: [200, 100, 400, 300, 500, 600, 700, 800, 900, 60000].map(latencyMs => ({ status: 'ok', latencyMs })), events: [] };
    assert.equal(summarizeTrace(ten).slowLatencyMs, 900, 'nine answers in ten came within this, and the one that hung is not it');
});

test('a run is ruled out of training by a rule that forbids it, not by a model no rule names', () => {
    const endpoint = (trainingUse, rule) => ({ role: 'brain', provider: 'some', model: 'model', trainingUse, rule });
    assert.deepEqual(ruledOut({ endpoints: [endpoint('not_allowed', 'maker-terms'), endpoint('not_allowed', 'maker-terms')] }), ['maker-terms']);
    assert.deepEqual(ruledOut({ endpoints: [endpoint('allowed', 'open-weights'), endpoint('not_allowed', 'maker-terms')] }), ['maker-terms'],
        'one forbidden endpoint is enough: the run has its replies in it');
    assert.deepEqual(ruledOut({ endpoints: [endpoint('unknown', null)] }), [], 'a rule may yet allow a model none names');
    assert.deepEqual(ruledOut({ endpoints: [endpoint('allowed', 'open-weights')] }), []);
    assert.deepEqual(ruledOut({ endpoints: [] }), []);
    assert.deepEqual(ruledOut(null), [], 'a run that wrote no manifest is kept for whoever looks into why');
});

test('a run can be kept as numbers alone, with nothing the model wrote', () => {
    const summary = { calls: 3, failedTools: 1, toolTroubles: ['newAction (failed): its code'] };
    const kept = withoutWords([{ name: 'said it has five', passed: false, detail: 'I have six | Hello' }], summary);
    assert.deepEqual(kept, { checks: [{ name: 'said it has five', passed: false }], summary: { calls: 3, failedTools: 1, toolTroubles: [] } });
    assert.equal(summary.toolTroubles.length, 1, 'the summary given is left as it was');
    assert.equal(withoutWords([], null).summary, null);
});

test('a round scores each scenario over the runs that count', () => {
    const run = (scenarioId, verdict, timeMs, calls = 4) => ({ scenarioId, verdict, timeMs,
        summary: { calls, promptTokens: 100, completionTokens: 10, costUsd: 0.01 } });
    const runs = [run('collect-logs', 'pass', 20000), run('collect-logs', 'fail', 60000, 9), run('collect-logs', 'error', 1000),
        run('craft-planks', 'pass', 8000), { scenarioId: 'craft-planks', verdict: 'error', timeMs: 500 }];
    assert.deepEqual(scoreRound(runs), [
        { scenarioId: 'collect-logs', passed: 1, counted: 2, errors: 1, medianTimeMs: 40000, medianCalls: 6.5, promptTokens: 200, completionTokens: 20, costUsd: 0.02 },
        { scenarioId: 'craft-planks', passed: 1, counted: 1, errors: 1, medianTimeMs: 8000, medianCalls: 4, promptTokens: 100, completionTokens: 10, costUsd: 0.01 },
    ]);
    const table = roundTable('some-model', runs);
    assert.match(table, /^\| some-model \| Passed \|/);
    assert.match(table, /\| collect-logs \| 1\/2 \(1 not counted\) \| 40\.0 \| 6\.5 \| 200 \| 20 \| \$0\.0200 \|/);
    assert.match(table, /\| \*\*All\*\* \| \*\*2\/3\*\* \|/);
});
