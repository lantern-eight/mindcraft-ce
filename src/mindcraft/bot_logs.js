// SPDX-License-Identifier: CC0-1.0
// What the MindServer keeps of each bot's live log (src/agent/live_log/): the last few hundred lines, in memory, for
// a page opened later and for `node main.js logs`. They outlive the bot's process, and go with the MindServer's.
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';

const MAX_LINES = 400;
// The most one line may take, whatever the bot's process sent.
const MAX_BYTES = 20000;

/** One bot's lines, oldest first. A line that comes again under its id takes the place of the first. */
export class BotLog {
    constructor(max = MAX_LINES) {
        this.max = max;
        this.lines = new Map();
    }

    /** Keeps a line, and says whether it is one. */
    put(line) {
        if (!line || typeof line !== 'object' || typeof line.id !== 'string' || typeof line.type !== 'string') return false;
        if (JSON.stringify(line).length > MAX_BYTES) return false;
        this.lines.set(line.id, line);
        while (this.lines.size > this.max) this.lines.delete(this.lines.keys().next().value);
        return true;
    }

    list() { return [...this.lines.values()]; }
}

/**
 * The end of a file of text, from the start of a line.
 * @param {string} file
 * @param {number} [bytes] - the most of it to read
 * @param {number|null} [since] - how long the file was before: only what was added after that is read
 * @returns {{text: string, size: number}} the text, and how long the file is; empty for one that is not there
 */
export function endOf(file, bytes = 16000, since = null) {
    let handle;
    try { handle = openSync(file, 'r'); } catch { return { text: '', size: 0 }; }
    try {
        const { size } = fstatSync(handle);
        const added = Number.isInteger(since) && since >= 0 && since <= size && size - since <= bytes;
        const from = added ? since : Math.max(0, size - bytes);
        const buffer = Buffer.alloc(size - from);
        const read = readSync(handle, buffer, 0, buffer.length, from);
        const text = buffer.toString('utf8', 0, read);
        return { text: from > 0 && !added ? text.slice(text.indexOf('\n') + 1) : text, size };
    } finally { closeSync(handle); }
}
