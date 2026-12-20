// SPDX-License-Identifier: CC0-1.0
// The gym's verdicts, the numbers it reads from a run's trace, and its table.
import test from 'node:test';
import assert from 'node:assert/strict';
import { verdictOf, summarizeTrace, scoreRound, roundTable } from './helpers/gym_report.js';

test('a run passes only when every check passed, and a broken harness is neither a pass nor a fail', () => {
    const yes = { name: 'has 3 oak_log', passed: true }, no = { name: 'said so', passed: false };
    assert.deepEqual(verdictOf([yes]), { verdict: 'pass', reason: '' });
    assert.deepEqual(verdictOf([yes, no]), { verdict: 'fail', reason: 'said so' });
    assert.deepEqual(verdictOf([yes, no], { timedOut: true }), { verdict: 'fail', reason: 'out of time: said so' });
    assert.deepEqual(verdictOf([]), { verdict: 'fail', reason: 'no checks' }, 'a scenario that checks nothing proves nothing');
    assert.deepEqual(verdictOf([yes], { error: new Error('the server stopped') }), { verdict: 'error', reason: 'the server stopped' });
});

test('a run\'s numbers come from its trace', () => {
    const trace = {
        calls: [
            { role: 'brain', status: 'ok', latencyMs: 900, usage: { promptTokens: 1000, completionTokens: 50, costUsd: 0.002 } },
            { role: 'task', status: 'ok', latencyMs: 300, usage: { promptTokens: 2000, completionTokens: 30, costUsd: 0.003 } },
            { role: 'task', status: 'ok', latencyMs: 500, usage: { promptTokens: 2100, completionTokens: 20, costUsd: null } },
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
        calls: 4, byRole: { brain: 1, task: 3 }, failedCalls: 1, promptTokens: 5100, completionTokens: 100, costUsd: 0.005,
        medianLatencyMs: 500, toolCalls: 3, failedTools: 1, droppedReplies: 1, directives: ['done'],
    });
    assert.equal(toolTroubles.length, 2, 'a tool that did what was asked is no trouble');
    assert.equal(toolTroubles[0], 'craftRecipe (failed): You do not have the resources.');
    assert.match(toolTroubles[1], /^collectBlocks \(blocked\): No reachable oak_log found nearby\./);
    assert.equal(toolTroubles[1].length, 'collectBlocks (blocked): '.length + 200, 'only the start of a long answer');
    const empty = summarizeTrace({ calls: [], events: [] });
    assert.equal(empty.costUsd, null, 'no reported cost is not a cost of nothing');
    assert.equal(empty.medianLatencyMs, null);
    assert.equal(summarizeTrace(null).calls, 0);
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
