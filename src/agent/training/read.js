// SPDX-License-Identifier: CC0-1.0
// Reads training traces back: one run's folder as plain objects, and the runs under a folder.
//
// A reader has two rules to keep. A log's last line may be cut off, when the process died while writing it,
// and is skipped. A field the reader does not know is left alone.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * The records of a `.jsonl` file, one per whole line. A line that is not whole JSON is skipped: only the last
 * can be, and it is the one a dying process was writing.
 * @param {string} file
 * @returns {object[]} empty when the file is not there
 */
export function readLines(file) {
    if (!existsSync(file)) return [];
    const records = [];
    for (const line of readFileSync(file, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        try { records.push(JSON.parse(line)); } catch { /* a cut-off line */ }
    }
    return records;
}

function readJson(file) {
    try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

/**
 * One run, read whole.
 * @param {string} dir - the run's folder
 * @returns {{dir: string, manifest: object|null, calls: object[], events: object[], decisions: object[],
 *     labels: object[], scenario: object|null, blob: (name: string) => Buffer|null,
 *     text: (name: string) => string|null, json: (name: string) => any}}
 *     `blob`, `text` and `json` read a blob by the name a record refers to it by
 */
export function readRun(dir) {
    const blob = name => {
        // A blob's name is a hash and an extension, never a path.
        if (typeof name !== 'string' || !/^[0-9a-f]{64}\.[a-z0-9]+$/.test(name)) return null;
        try { return readFileSync(path.join(dir, 'blobs', name)); } catch { return null; }
    };
    const text = name => blob(name)?.toString('utf8') ?? null;
    return {
        dir,
        manifest: readJson(path.join(dir, 'manifest.json')),
        calls: readLines(path.join(dir, 'calls.jsonl')),
        events: readLines(path.join(dir, 'events.jsonl')),
        decisions: readLines(path.join(dir, 'decisions.jsonl')),
        labels: readLines(path.join(dir, 'labels.jsonl')),
        scenario: readJson(path.join(dir, 'scenario.json')),
        blob, text,
        json: name => { try { return JSON.parse(text(name)); } catch { return null; } },
    };
}

/**
 * The run folders under a bot's traces folder, oldest first. A run's folder is named for when it started.
 * @param {string} root - `training/<bot>`
 * @returns {string[]} their paths
 */
export function listRuns(root) {
    if (!existsSync(root)) return [];
    return readdirSync(root, { withFileTypes: true })
        .filter(entry => entry.isDirectory() && /^\d{8}-\d{6}-[0-9a-f]{4}$/.test(entry.name))
        .map(entry => path.join(root, entry.name)).sort();
}
