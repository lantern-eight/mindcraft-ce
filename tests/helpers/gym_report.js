// SPDX-License-Identifier: CC0-1.0
// What the gym (tests/live/gym.js) says about a run: a scenario's verdict from its checks, the numbers read
// back from the run's training trace, and the table of a whole round.
//
// Nothing here starts a server or a model, so all of it is unit-tested.
import { isFailureReply } from '../../src/models/failure_replies.js';

/**
 * A scenario's verdict from how its run went.
 * @param {{name: string, passed: boolean, detail?: string}[]} checks - each check's last answer
 * @param {object} [how]
 * @param {boolean} [how.timedOut] - the time ran out before every check passed
 * @param {Error|null} [how.error] - the harness itself broke (the server, the agent's process)
 * @param {string|null} [how.unanswered] - why the model's host left the run without an answer (`unansweredBy`)
 * @returns {{verdict: 'pass'|'fail'|'error', reason: string}} `error` is the harness's fault or the host's, not
 *     the model's: such a run is left out of scores and out of training
 */
export function verdictOf(checks, { timedOut = false, error = null, unanswered = null } = {}) {
    if (error) return { verdict: 'error', reason: String(error.message || error) };
    const failed = checks.filter(check => !check.passed);
    if (!failed.length && checks.length) return { verdict: 'pass', reason: '' };
    // A model that was never heard from has not failed the scenario. A run that passed all the same has passed.
    if (unanswered) return { verdict: 'error', reason: unanswered };
    const names = failed.map(check => check.name).join('; ') || 'no checks';
    return { verdict: 'fail', reason: timedOut ? `out of time: ${names}` : names };
}

// Whether the model answered a request. One that wrote something did, whatever became of it: a reply that was cut
// off, or was no tool call that could be read, is recorded as an error and is the model's own. Without tool calls
// a provider puts a line of its own in place of the reply it did not get, which is no answer.
const answered = call => call.usage?.completionTokens > 0 || (call.status === 'ok' && !isFailureReply(call.reply?.content));

/**
 * Whether a run was left without an answer by the model's host: the last request that was waited for got none
 * (a busy host, a request that hung). An agent whose model does not answer says so and waits to be asked again,
 * which in a scenario nobody does, so the time runs out on a model that never played. A request the agent itself
 * dropped says nothing about the host, unless no other was made.
 * @param {{calls: object[]}|null} trace - the run, as `readRun` gives it
 * @returns {string|null} what to say of it, or null when the model answered
 */
export function unansweredBy(trace) {
    const calls = trace?.calls || [];
    const last = calls.findLast(call => call.status !== 'cancelled') ?? calls.at(-1);
    if (last && answered(last)) return null;
    const said = last && (last.error ?? last.reply?.content);
    const why = last ? `${last.status === 'ok' ? 'error' : last.status}${said ? `, ${String(said).slice(0, 120)}` : ''}` : 'no request was made';
    return `the model's host did not answer: ${why}`;
}

const median = numbers => {
    if (!numbers.length) return null;
    const sorted = [...numbers].sort((a, b) => a - b);
    const middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
// The number nine in ten are at or under: the slow end, without the one answer that hung.
const ninth = numbers => {
    if (!numbers.length) return null;
    const sorted = [...numbers].sort((a, b) => a - b);
    return sorted[Math.max(0, Math.ceil(sorted.length * 0.9) - 1)];
};

/**
 * The rules that say a run's replies may never be trained on. A run with one is of no use as an example, so the
 * gym keeps its numbers and not its trace. An endpoint no rule names is another matter: a rule may yet allow it.
 * @param {{endpoints?: {trainingUse: string, rule: string|null}[]}|null} manifest - the run's manifest
 * @returns {string[]} each such rule's name, once
 */
export function ruledOut(manifest) {
    return [...new Set((manifest?.endpoints || [])
        .filter(endpoint => endpoint.trainingUse === 'not_allowed' && endpoint.rule).map(endpoint => endpoint.rule))];
}

/**
 * A run's checks and numbers without anything the model wrote: what a check saw may be what the bot said, and
 * what a tool answered may quote what it was given.
 * @param {{name: string, passed: boolean, detail?: string}[]} checks
 * @param {object|null} summary - as summarizeTrace gives it
 * @returns {{checks: {name: string, passed: boolean}[], summary: object|null}}
 */
export function withoutWords(checks, summary) {
    return { checks: checks.map(({ name, passed }) => ({ name, passed })), summary: summary && { ...summary, toolTroubles: [] } };
}

/**
 * The numbers of one run, read from its trace (`readRun` in src/agent/training/read.js).
 * @param {{calls: object[], events: object[]}} trace
 * @returns {{calls: number, byRole: Object<string, number>, failedCalls: number, promptTokens: number,
 *     cachedTokens: number, cacheWriteTokens: number, completionTokens: number, costUsd: number|null,
 *     medianLatencyMs: number|null, slowLatencyMs: number|null, toolCalls: number,
 *     failedTools: number, toolTroubles: string[], droppedReplies: number, directives: string[]}}
 *     `costUsd` is null when no call reported a cost: the cached and cache-write tokens, both counted in
 *     `promptTokens`, are what a price list needs to work one out; `slowLatencyMs` is the time nine answers in
 *     ten came within; `toolTroubles` is each tool that did not do what was asked,
 *     with the start of what the game said, so a round's file says why a run failed without its trace;
 *     `directives` is each directive's outcome, in order
 */
export function summarizeTrace(trace) {
    const calls = trace?.calls || [], events = trace?.events || [];
    const byRole = {};
    for (const call of calls) byRole[call.role] = (byRole[call.role] || 0) + 1;
    const costs = calls.map(call => call.usage?.costUsd).filter(cost => cost != null);
    const toolEnds = events.filter(event => event.type === 'tool_end');
    const latencies = calls.filter(call => call.status === 'ok').map(call => call.latencyMs);
    const sum = field => calls.reduce((total, call) => total + (call.usage?.[field] || 0), 0);
    return {
        calls: calls.length, byRole,
        failedCalls: calls.filter(call => call.status !== 'ok').length,
        promptTokens: sum('promptTokens'), cachedTokens: sum('cachedTokens'), cacheWriteTokens: sum('cacheWriteTokens'),
        completionTokens: sum('completionTokens'),
        costUsd: costs.length ? costs.reduce((total, cost) => total + cost, 0) : null,
        medianLatencyMs: median(latencies), slowLatencyMs: ninth(latencies),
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
