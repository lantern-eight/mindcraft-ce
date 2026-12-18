// SPDX-License-Identifier: CC0-1.0
// What the gym (tests/live/gym.js) says about a run: a scenario's verdict from its checks, the numbers read
// back from the run's training trace, and the table of a whole round.
//
// Nothing here starts a server or a model, so all of it is unit-tested.

/**
 * A scenario's verdict from how its run went.
 * @param {{name: string, passed: boolean, detail?: string}[]} checks - each check's last answer
 * @param {object} [how]
 * @param {boolean} [how.timedOut] - the time ran out before every check passed
 * @param {Error|null} [how.error] - the harness itself broke (the server, the agent's process)
 * @returns {{verdict: 'pass'|'fail'|'error', reason: string}} `error` is the harness's fault, not the model's:
 *     such a run is left out of scores and out of training
 */
export function verdictOf(checks, { timedOut = false, error = null } = {}) {
    if (error) return { verdict: 'error', reason: String(error.message || error) };
    const failed = checks.filter(check => !check.passed);
    if (!failed.length && checks.length) return { verdict: 'pass', reason: '' };
    const names = failed.map(check => check.name).join('; ') || 'no checks';
    return { verdict: 'fail', reason: timedOut ? `out of time: ${names}` : names };
}

const median = numbers => {
    if (!numbers.length) return null;
    const sorted = [...numbers].sort((a, b) => a - b);
    const middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/**
 * The numbers of one run, read from its trace (`readRun` in src/agent/training/read.js).
 * @param {{calls: object[], events: object[]}} trace
 * @returns {{calls: number, byRole: Object<string, number>, failedCalls: number, promptTokens: number,
 *     completionTokens: number, costUsd: number|null, medianLatencyMs: number|null, toolCalls: number,
 *     failedTools: number, toolTroubles: string[], droppedReplies: number, directives: string[]}}
 *     `costUsd` is null when no call reported a cost; `toolTroubles` is each tool that did not do what was asked,
 *     with the start of what the game said, so a round's file says why a run failed without its trace;
 *     `directives` is each directive's outcome, in order
 */
export function summarizeTrace(trace) {
    const calls = trace?.calls || [], events = trace?.events || [];
    const byRole = {};
    for (const call of calls) byRole[call.role] = (byRole[call.role] || 0) + 1;
    const costs = calls.map(call => call.usage?.costUsd).filter(cost => cost != null);
    const toolEnds = events.filter(event => event.type === 'tool_end');
    return {
        calls: calls.length, byRole,
        failedCalls: calls.filter(call => call.status !== 'ok').length,
        promptTokens: calls.reduce((sum, call) => sum + (call.usage?.promptTokens || 0), 0),
        completionTokens: calls.reduce((sum, call) => sum + (call.usage?.completionTokens || 0), 0),
        costUsd: costs.length ? costs.reduce((sum, cost) => sum + cost, 0) : null,
        medianLatencyMs: median(calls.filter(call => call.status === 'ok').map(call => call.latencyMs)),
        toolCalls: toolEnds.length,
        failedTools: toolEnds.filter(event => event.status === 'failed').length,
        toolTroubles: toolEnds.filter(event => event.status !== 'ok')
            .map(event => `${event.name} (${event.status}): ${String(event.text ?? '').slice(0, 200)}`),
        droppedReplies: events.filter(event => event.type === 'reply_dropped').length,
        directives: events.filter(event => event.type === 'directive_end').map(event => event.outcome),
    };
}

/**
 * A round's score for each scenario: how many runs passed of those that count. A run whose verdict is `error`
 * does not count either way.
 * @param {{scenarioId: string, verdict: string, timeMs: number, summary?: object}[]} runs
 * @returns {{scenarioId: string, passed: number, counted: number, errors: number, medianTimeMs: number|null,
 *     medianCalls: number|null, promptTokens: number, completionTokens: number, costUsd: number|null}[]}
 */
export function scoreRound(runs) {
    const ids = [...new Set(runs.map(run => run.scenarioId))];
    return ids.map(scenarioId => {
        const mine = runs.filter(run => run.scenarioId === scenarioId);
        const counted = mine.filter(run => run.verdict !== 'error');
        const costs = counted.map(run => run.summary?.costUsd).filter(cost => cost != null);
        return {
            scenarioId, passed: counted.filter(run => run.verdict === 'pass').length, counted: counted.length,
            errors: mine.length - counted.length,
            medianTimeMs: median(counted.map(run => run.timeMs)),
            medianCalls: median(counted.filter(run => run.summary).map(run => run.summary.calls)),
            promptTokens: counted.reduce((sum, run) => sum + (run.summary?.promptTokens || 0), 0),
            completionTokens: counted.reduce((sum, run) => sum + (run.summary?.completionTokens || 0), 0),
            costUsd: costs.length ? costs.reduce((sum, cost) => sum + cost, 0) : null,
        };
    });
}

const seconds = ms => ms == null ? '-' : (ms / 1000).toFixed(1);
const dollars = cost => cost == null ? '-' : `$${cost.toFixed(4)}`;

/**
 * A round as a Markdown table, a row per scenario and a last row for the whole round.
 * @param {string} label - what played: a name for the models
 * @param {object[]} runs - as scoreRound takes them
 * @returns {string}
 */
export function roundTable(label, runs) {
    const rows = scoreRound(runs);
    const lines = [
        `| ${label} | Passed | Median time (s) | Median model calls | Tokens in | Tokens out | Cost |`,
        '|---|---|---|---|---|---|---|',
        ...rows.map(row => `| ${row.scenarioId} | ${row.passed}/${row.counted}${row.errors ? ` (${row.errors} not counted)` : ''} | ${seconds(row.medianTimeMs)} | ${row.medianCalls ?? '-'} | ${row.promptTokens} | ${row.completionTokens} | ${dollars(row.costUsd)} |`),
    ];
    const total = (field) => rows.reduce((sum, row) => sum + row[field], 0);
    const costs = rows.map(row => row.costUsd).filter(cost => cost != null);
    lines.push(`| **All** | **${total('passed')}/${total('counted')}** | | | ${total('promptTokens')} | ${total('completionTokens')} | ${dollars(costs.length ? costs.reduce((sum, cost) => sum + cost, 0) : null)} |`);
    return lines.join('\n');
}
