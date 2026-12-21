// SPDX-License-Identifier: CC0-1.0
// The two files of a run that the agent does not write: ratings, which anyone may add at any time, and
// the scenario's verdict, which whatever ran the scenario writes once.
import { appendFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { SCHEMA } from './recorder.js';

/**
 * Adds one rating to a run's `labels.jsonl`.
 * @param {string} dir - the run's folder
 * @param {object} label
 * @param {{callId: string}|{toolCallId: string}|{directiveId: string}|{run: true}} label.target - what is rated
 * @param {'up'|'down'|1|2|3|4|5} label.rating
 * @param {string} [label.note]
 * @param {string} [label.by] - `human`, `judge:<model>` or `rule:<name>`
 * @param {number} [label.ts]
 */
export function appendLabel(dir, { target, rating, note = '', by = 'human', ts = Date.now() }) {
    const targets = ['callId', 'toolCallId', 'directiveId', 'run'].filter(key => target?.[key] != null);
    if (targets.length !== 1) throw new Error('A label rates exactly one of a call, a tool call, a directive or the run');
    if (!['up', 'down', 1, 2, 3, 4, 5].includes(rating)) throw new Error('A rating is "up", "down" or a number from 1 to 5');
    appendFileSync(path.join(dir, 'labels.jsonl'), JSON.stringify({ ts, target, rating, ...(note ? { note } : {}), by }) + '\n');
}

/**
 * Writes a run's `scenario.json`: which scenario was played and how it came out.
 * @param {string} dir - the run's folder
 * @param {object} scenario
 * @param {string} scenario.scenarioId
 * @param {string} [scenario.suite]
 * @param {string} scenario.playId - names one playing of the scenario; bots that played it together share it
 * @param {number|string|null} [scenario.seed]
 * @param {string} scenario.startedAt
 * @param {string} scenario.endedAt
 * @param {'pass'|'fail'|'error'} scenario.verdict - `error` when the harness broke, not the model: such a run
 *     is left out of scores and out of training
 * @param {string} [scenario.reason]
 * @param {{name: string, passed: boolean, detail?: string}[]} [scenario.checks]
 * @param {number} [scenario.timeMs]
 */
export function writeScenario(dir, scenario) {
    if (!['pass', 'fail', 'error'].includes(scenario?.verdict)) throw new Error('A verdict is pass, fail or error');
    const file = path.join(dir, 'scenario.json');
    const temporary = `${file}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify({ schema: SCHEMA, ...scenario }, null, 2) + '\n');
    renameSync(temporary, file);
}
