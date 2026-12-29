// SPDX-License-Identifier: CC0-1.0
// The failure log, as a module of the agent (docs/failure-log.md): what the bot fails at, counted over its life, for
// whoever runs it. Nothing of it is told to a model, and it asks none.
//
// It hears how each tool call ended, and how each job did, from the agent system (its `events`, agents/system.js). An
// agent on text commands has no agent system: there its actions are watched (ACTION), which say what was done and how
// it ended, and not to what.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ACTION } from '../action/points.js';
import { getCommand } from '../commands/index.js';
import { defineModule, runAlone } from '../framework/index.js';
import { createFailures, subjectOf } from './failures.js';

const SAVE_MS = 30000;
/** The Task's own controls, which do nothing in the game. */
const CONTROLS = new Set(['taskDone', 'taskBlocked', 'requestTools']);
/** Codes of a call that was never carried out: a full tool budget, a walk before it that failed, someone speaking (both agents/task.js), or the person at the page (page/pause.js). */
const NOT_TRIED = new Set(['tool_budget', 'not_there', 'spoken_to', 'skipped', 'told']);
const FAILED = new Set(['failed', 'blocked']);

export const failureLog = defineModule({
    name: 'failure_log',
    about: 'Counts what the bot fails at, for whoever runs it',
    enabled: config => config.failure_log === true,
    settings: ['failure_log'],
    setup,
});

/** Sets it up on an agent by hand (a test, a live scene). `options.file` is where it is kept. Null when it is off. */
export const installFailureLog = (agent, options) => runAlone(failureLog, agent, options);

export default failureLog;

function setup(ctx) {
    const { agent } = ctx;
    const file = ctx.options.file ?? path.join('bots', agent.name, 'failures.json');
    const failures = createFailures(readFile(file));
    let dirty = false;
    // The last failure since the job in hand began: what a job that ends blocked ended on.
    let last = null;

    const failed = (tool, args, { code, status, text }) => {
        last = failures.add({ tool, code: code ?? status, subject: subjectOf(args, getCommand(`!${tool}`, agent)?.params), words: text });
        dirty = true;
    };
    // A job that ended with no tool's failure behind it is a group of its own, `job`.
    const jobEnded = (words, status, on = last) => {
        failures.endedJob(on ?? failures.add({ tool: 'job', code: status, words }));
        last = null;
        dirty = true;
        save();
    };
    const save = () => {
        if (!dirty) return;
        try {
            mkdirSync(path.dirname(file), { recursive: true });
            writeFileSync(`${file}.tmp`, JSON.stringify({ version: 1, failures: failures.groups() }, null, 2));
            renameSync(`${file}.tmp`, file); // whole or not at all
            dirty = false;
        } catch (error) { console.warn('[failure log] Could not save:', error.message); }
    };

    const events = agent.agentSystem?.events;
    if (events) {
        ctx.listen(events, 'tool_end', ({ call, result, ran = call?.name, args = call?.arguments }) => {
            if (FAILED.has(result?.status) && !NOT_TRIED.has(result.code) && !CONTROLS.has(ran)) failed(ran, args, result);
        });
        ctx.listen(events, 'directive', ({ previous, current, last: ended }) => {
            // One that a usage limit paused has failed at nothing.
            if (previous && !current && ended?.id === previous.id && ['blocked', 'paused'].includes(ended.outcome) && !ended.result?.limited) {
                const { error, result } = ended;
                // An error is the model's request failing, not a tool, and work that stalled names the failure it ended on.
                jobEnded(error ?? result?.blocker ?? result?.chat_response ?? '', ended.outcome, error || (result?.stalled && !result.blocker) ? null : last);
            }
            last = null;
        });
        // An answer of a single agent is no job with an outcome; one that got nowhere is told by itself.
        ctx.listen(events, 'stalled', ({ kind, blocker }) => { if (!agent.agentSystem.currentDirective) jobEnded(blocker ?? '', kind, blocker ? last : null); });
    } else {
        ctx.observe(ACTION, ({ args: [label], result }) => {
            if (label?.startsWith?.('action:') && FAILED.has(result?.status)) failed(label.slice('action:'.length), {}, result);
        });
    }
    ctx.every(SAVE_MS, save);
    ctx.at('end', save);
    ctx.own(save); // switched off while the bot plays
    return { groups: failures.groups, save };
}

/** The groups a file holds. One that cannot be read is put aside, and the count starts again. */
function readFile(file) {
    let text;
    try { text = readFileSync(file, 'utf8'); } catch { return []; }
    try {
        const { failures } = JSON.parse(text);
        if (Array.isArray(failures)) return failures;
        throw new Error('it holds no list');
    } catch (error) {
        console.warn(`[failure log] ${file} cannot be read (${error.message}) and is put aside.`);
        try { renameSync(file, `${file}.broken`); } catch { /* it stays, and is written over */ }
        return [];
    }
}
