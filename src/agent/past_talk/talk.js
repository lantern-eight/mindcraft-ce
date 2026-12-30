// SPDX-License-Identifier: CC0-1.0
// What was said before, read from the bot's own histories: bots/<name>/histories/, a file for each time it ran, with the
// turns that have left its conversation (history.js). Nothing here writes them.
//
// Only talk is read: what players and other bots said, and what the bot said. What its commands answered is left out, since
// it was true of that moment, and so are its own calls: in a working bot's history they are nearly all there is, and would
// drown the talk. A sentence within a call stays (a job told of as done, a message to another bot).
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const MOST_FILES = 300; // the newest
const SENTENCE = 4;     // words: fewer in a call is a name or a choice
const isTurn = turn => (turn?.role === 'user' || turn?.role === 'assistant') && typeof turn.content === 'string';

const TOOL_CALL = /^Tool call \w+: (.*)$/gm;                          // as agents/task.js writes one down
const COMMAND = /!\w+\(((?:"(?:[^"\\]|\\.)*"|[^")])*)\)|!\w+\s*$/gm; // !command("a", 1) in the text
const QUOTED = /"((?:[^"\\]|\\.)*)"/g;
const isSentence = text => text.trim().split(/\s+/).length >= SENTENCE && !/[;{}]\s*$/m.test(text); // and no code

/** What the bot said in a turn, without its calls but for the sentences in them. */
export function wordsSaid(content) {
    const sentences = texts => texts.filter(text => typeof text === 'string' && isSentence(text)).join(' ');
    return content.replace(TOOL_CALL, (_, args) => {
        try { return sentences(Object.entries(JSON.parse(args) ?? {}).filter(([name]) => name !== 'query').map(([, value]) => value)); } catch { return ''; }
    }).replace(COMMAND, (_, args = '') => sentences([...args.matchAll(QUOTED)].map(match => match[1]))).replace(/\n{2,}/g, '\n').trim();
}

/** When a file was begun, by its name (2026-12-17T19-56-20-123Z.json), or by its date on disk for an older name. */
function begun(name, stat) {
    const [, day, hour, minute, second] = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})/.exec(name) ?? [];
    return day ? Date.parse(`${day}T${hour}:${minute}:${second}Z`) : stat.mtimeMs;
}

/**
 * A reader of a bot's old talk. A file is read again only when it has changed.
 * @param {string} folder
 * @returns {() => {talk: {role: string, text: string, time: number, file: string}[], key: string}} the talk, oldest first,
 *   and a key that changes when any of it does
 */
export function talkReader(folder) {
    const read = new Map(); // file -> { key, begun, turns }
    return () => {
        let names = [];
        try { names = readdirSync(folder).filter(name => name.endsWith('.json')); } catch { /* it hasn't talked yet */ }
        const files = [];
        for (const name of names) {
            try {
                const stat = lstatSync(path.join(folder, name)); // a link could lead out of the bot's folder
                if (stat.isFile()) files.push({ name, begun: begun(name, stat), key: `${stat.size}:${stat.mtimeMs}` });
            } catch { /* gone since */ }
        }
        const kept = files.sort((a, b) => a.begun - b.begun).slice(-MOST_FILES);
        for (const name of read.keys()) if (!kept.some(file => file.name === name)) read.delete(name);
        for (const { name, begun: time, key } of kept) {
            if (read.get(name)?.key === key) continue;
            try {
                const turns = JSON.parse(readFileSync(path.join(folder, name), 'utf8'));
                const talk = turns.filter(isTurn).map(turn => ({
                    role: turn.role, text: turn.role === 'assistant' ? wordsSaid(turn.content) : turn.content.trim(), time: turn.time ?? time, file: name,
                }));
                read.set(name, { key, turns: talk.filter(turn => turn.text) });
            } catch { /* being written: as it was, until the next time */ }
        }
        return { talk: kept.flatMap(({ name }) => read.get(name)?.turns ?? []), key: kept.map(({ name }) => `${name}:${read.get(name)?.key}`).join() };
    };
}
