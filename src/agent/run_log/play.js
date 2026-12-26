// SPDX-License-Identifier: CC0-1.0
// Reads a play for its scorecard: the traces of its runs, and what a harness kept beside them.
//
// A long run's calls are a hundred megabytes, nearly all of it the prompts. They are read a line at a time, and only
// what a scorecard counts is kept.
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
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

/** A play as the long-play runner leaves it: a folder with `play.json`. The folder of one run is a play of its own. */
export function playFolder(dir) {
    if (existsSync(path.join(dir, 'manifest.json'))) return { runs: [dir] };
    const play = json(path.join(dir, 'play.json'));
    if (!play) throw new Error(`${dir} holds neither a long play (play.json) nor the trace of a run (manifest.json)`);
    const runs = (play.runs ?? []).filter(run => existsSync(run));
    if (!runs.length) throw new Error(`None of the traces ${dir} names are here: ${(play.runs ?? []).join(', ') || 'it names none'}`);
    const world = path.join(dir, 'world');
    return { runs, label: play.label ?? null, nudges: play.nudges ?? null, world: existsSync(world) ? world : null };
}

/** The bots that have traces under a folder. */
export const botsUnder = root => (existsSync(root) ? readdirSync(root).filter(name => statSync(path.join(root, name)).isDirectory()) : []);

/** When a run began, from its folder's name (`YYYYMMDD-HHMMSS-xxxx`, UTC). */
export function beganAt(dir) {
    const [, y, mo, d, h, mi, s] = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)/.exec(path.basename(dir)) ?? [];
    return y ? Date.UTC(y, mo - 1, d, h, mi, s) : NaN;
}

/** A bot's runs that began at or after a time, or, with none given, its latest one. */
export function runsSince(root, bot, since = null) {
    const runs = listRuns(path.join(root, bot));
    return since === null ? runs.slice(-1) : runs.filter(dir => beganAt(dir) >= since);
}
