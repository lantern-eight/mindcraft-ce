// SPDX-License-Identifier: CC0-1.0
// Reads a play for its scorecard: the traces of its runs, and what a harness kept beside them.
//
// A long run's calls are a hundred megabytes, nearly all of it the prompts. They are read a line at a time, and only
// what a scorecard counts is kept.
import { closeSync, createReadStream, existsSync, fstatSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { listRuns } from '../training/read.js';
import { gameStats } from './game_stats.js';

async function records(file, take) {
    if (!existsSync(file)) return [];
    const kept = [];
    for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
        // The last line of a run that is going on, or whose process died, can be cut off.
        try { if (line) kept.push(take(JSON.parse(line))); } catch { /* cut off */ }
    }
    return kept;
}

const json = file => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };

/** One run, less its prompts and replies. */
export async function readRunBriefly(dir) {
    if (!existsSync(path.join(dir, 'manifest.json'))) throw new Error(`${dir} holds no trace of a run`);
    return {
        dir, manifest: json(path.join(dir, 'manifest.json')), events: await records(path.join(dir, 'events.jsonl'), event => event),
        calls: await records(path.join(dir, 'calls.jsonl'), ({ ts, role, model, servedModel, latencyMs, status, usage, state }) => ({ ts, role, model: servedModel ?? model, latencyMs, status, usage, state })),
    };
}

/**
 * @param {string[]} dirs - the folders of the play's runs
 * @param {object} [extra] - `label`, `nudges` (when each was given), `world` (a saved Java world, for the game's own counts)
 */
export async function readPlay(dirs, { label = null, nudges = null, world = null } = {}) {
    const runs = [];
    for (const dir of [...dirs].sort()) runs.push(await readRunBriefly(dir));
    const bot = runs.at(-1)?.manifest?.botName;
    return { runs, ...(label ? { label } : {}), nudges, game: world && bot ? gameStats(world, bot) : null };
}

/** The bots of a long play's `play.json`. A play of 3.9.0 has one, written straight into it. */
export const playersOf = play => play.players ?? [{ name: play.name, label: play.label, runs: play.runs, nudges: play.nudges, spentUsd: play.spentUsd }];

/**
 * What a folder has to make scorecards of: what the long-play runner left, a folder with `play.json`, or the folder of one run.
 * @returns {{runs: string[], label?: string|null, nudges?: number[]|null, world?: string|null}[]} one for each bot that played
 */
export function playFolder(dir) {
    if (existsSync(path.join(dir, 'manifest.json'))) return [{ runs: [dir] }];
    const play = json(path.join(dir, 'play.json'));
    if (!play) throw new Error(`${dir} holds neither a long play (play.json) nor the trace of a run (manifest.json)`);
    const world = path.join(dir, 'world'), players = playersOf(play);
    const here = players.map(({ runs, label, nudges }) => ({ runs: (runs ?? []).filter(run => existsSync(run)), label: label ?? null, nudges: nudges ?? null, world: existsSync(world) ? world : null }))
        .filter(({ runs }) => runs.length);
    if (!here.length) throw new Error(`None of the traces ${dir} names are here: ${players.flatMap(({ runs }) => runs ?? []).join(', ') || 'it names none'}`);
    return here;
}

/** The bots that have traces under a folder. */
export const botsUnder = root => (existsSync(root) ? readdirSync(root).filter(name => statSync(path.join(root, name)).isDirectory()) : []);

/** When a run began, from its folder's name (`YYYYMMDD-HHMMSS-xxxx`, UTC). */
export function beganAt(dir) {
    const [, y, mo, d, h, mi, s] = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)/.exec(path.basename(dir)) ?? [];
    return y ? Date.UTC(y, mo - 1, d, h, mi, s) : NaN;
}

// How much of the end of a run's events is read to find the last of them: enough for many.
const TAIL_BYTES = 64_000;
/** When the last thing written of a run happened, or null when nothing was. */
function lastAt(dir) {
    let file;
    try { file = openSync(path.join(dir, 'events.jsonl'), 'r'); } catch { return null; }
    try {
        const { size } = fstatSync(file), tail = Buffer.alloc(Math.min(size, TAIL_BYTES));
        readSync(file, tail, 0, tail.length, size - tail.length);
        for (const line of tail.toString('utf8').split('\n').reverse()) try { return JSON.parse(line).ts; } catch { /* cut off, at either end */ }
        return null;
    } finally { closeSync(file); }
}

/** A bot's runs that went on after a time, whole, or, with none given, its latest one. */
export function runsSince(root, bot, since = null) {
    const runs = listRuns(path.join(root, bot));
    return since === null ? runs.slice(-1) : runs.filter(dir => beganAt(dir) >= since || lastAt(dir) > since);
}
