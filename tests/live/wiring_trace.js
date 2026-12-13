// SPDX-License-Identifier: CC0-1.0
// What is attached to a running agent, and in what order: a listing made from a real start, not from reading
// the code.
//   node tests/live/wiring_trace.js [--edition=java|bedrock] [--port=55921] [--mind-port=8086] [--out=<file>]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker and the `bedrock` branch's libraries (stage.js). It makes no model calls.
//
// It starts the whole agent (the MindServer and an agent's own process) with every module on, lets it stand a
// few seconds, has it die once so that a second spawn is seen, and prints:
//
//   1. every method of the bot, the agent, the action runner and the mode controller that something replaced,
//      in the order the replacements were made (the last one is the outermost), with the file that made each
//      and the moment of the start it came after;
//   2. every other property those files set on them (the handles modules leave on the agent and the bot);
//   3. which files listen to which of the bot's events;
//   4. the kernel's own listing (docs/framework.md): the modules in order, and who stands where at each
//      lifetime, slot and pipeline, after the first spawn and again after the second when it differs.
//
// Nothing is checked: it is a measure, to read when changing how modules attach. The watching is done by
// tests/helpers/wiring_trace_preload.mjs, loaded into the agent's process.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { openStage, delay, GROUND_Y } from './stage.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { startAgent } from '../helpers/whole_agent.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const NAME = 'CEWiring';

const dir = mkdtempSync(path.join(tmpdir(), 'wiring-trace-'));
const traceFile = path.join(dir, 'trace.jsonl');
writeFileSync(traceFile, '');
process.env.WIRING_TRACE_FILE = traceFile;
process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ''} --import=${pathToFileURL(path.resolve('tests/helpers/wiring_trace_preload.mjs')).href}`.trim();

const stage = await openStage({ port: Number(arg('port') || 55921) });
let agent = null;
try {
    await stage.keepLoaded(-16, -16, 16, 16);
    await stage.noSpawning();
    await stage.clearEntities();

    // A model that is never asked: nothing is said to the agent.
    const transcript = path.join(dir, 'replies.json');
    writeFileSync(transcript, JSON.stringify([]));
    const profile = { name: NAME, model: { api: 'replay', model: transcript }, embedding: false, use_function_calling: true };
    rmSync(`bots/${NAME}`, { recursive: true, force: true });
    agent = await startAgent({ profile, dir, settings: {
        ...stage.settings, ...fairPlaySettings(), mindserver_port: Number(arg('mind-port') || 8086), init_message: '',
        num_examples: 0, load_memory: false,
    } });
    await stage.cmd(`tp ${NAME} 0.5 ${GROUND_Y} 0.5 0 0`);
    await delay(8000);
    // A death and the spawn after it: what is attached again on each spawn shows as a second set.
    await stage.cmd(`kill ${NAME}`);
    await delay(10000);
} finally {
    await agent?.stop();
    await stage.stop();
}

const records = readFileSync(traceFile, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
rmSync(dir, { recursive: true, force: true });
rmSync(`bots/${NAME}`, { recursive: true, force: true });

// Each record is placed after the last moment of the start that came before it.
let moment = 'before the bot';
for (const record of records) {
    if (record.what === 'moment') moment = record.moment;
    else record.after = moment;
}

const ours = by => !by.startsWith('node_modules/');
const sets = records.filter(r => r.what === 'set');
const replaced = new Map(); // target -> [{by, after}], in order
const handles = new Map(); // target -> [{by, after}]
for (const set of sets) {
    const wrapped = set.was === 'function' && set.now === 'function';
    // A method a library puts in place is the base others wrap, so it is listed only for a target our code
    // wraps too.
    const into = wrapped ? replaced : ours(set.by) && set.was === 'undefined' ? handles : null;
    if (!into) continue;
    if (!into.has(set.target)) into.set(set.target, []);
    into.get(set.target).push({ by: set.by, after: set.after });
}

const lines = [];
lines.push('# Methods replaced, in the order it happened (the last is the outermost)');
for (const [target, list] of [...replaced].sort(([a], [b]) => a.localeCompare(b))) {
    if (!list.some(entry => ours(entry.by))) continue;
    lines.push(target);
    for (const entry of list) lines.push(`    ${entry.by}    (after: ${entry.after})`);
}
lines.push('', '# Properties our code added');
for (const [target, list] of [...handles].sort(([a], [b]) => a.localeCompare(b)))
    lines.push(`${target}    ${[...new Set(list.map(entry => `${entry.by} (after: ${entry.after})`))].join(', ')}`);
lines.push('', "# Listeners on the bot's events, by file");
const listeners = new Map();
for (const record of records.filter(r => r.what === 'listener' && ours(r.by))) {
    if (!listeners.has(record.event)) listeners.set(record.event, []);
    listeners.get(record.event).push(`${record.by} (after: ${record.after})`);
}
for (const [event, list] of [...listeners].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(event);
    for (const by of list) lines.push(`    ${by}`);
}
for (const [index, record] of records.filter(r => r.what === 'kernel').entries()) {
    lines.push('', `# The kernel's listing${index ? ', where a later spawn changed it' : ''} (after: ${record.after})`, '');
    lines.push(...record.text.trimEnd().split('\n').map(line => (line.startsWith('# ') ? `## ${line.slice(2)}` : line)));
}

const text = lines.join('\n') + '\n';
if (arg('out')) writeFileSync(arg('out'), text);
process.stdout.write(text);
