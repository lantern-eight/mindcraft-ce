// SPDX-License-Identifier: CC0-1.0
// `!pastTalk`: what was said before about something, in the words it was said in.
import { ago } from '../memory/index.js';
import { find, indexOf, words } from './search.js';

const TURN_CHARS = 300, ALL_CHARS = 2500;
/** A turn on one line, a long one cut down to the part that is about what was asked. */
export function short(text, asked = []) {
    const line = text.replace(/\s+/g, ' ');
    if (line.length <= TURN_CHARS) return line;
    const at = Math.min(...asked.map(word => line.toLowerCase().indexOf(word)).filter(i => i >= 0));
    const start = at - TURN_CHARS / 2, space = line.indexOf(' ', start);
    // At the start of a word, where there is one before the match: some languages write none.
    const from = !Number.isFinite(at) || start <= 0 ? 0 : space >= 0 && space < at ? space + 1 : start;
    const end = from + TURN_CHARS;
    return `${from ? '...' : ''}${line.slice(from, end)}${end < line.length ? '...' : ''}`;
}

/**
 * The passages of old talk about something: each a turn found and the ones before and after it, in the order they were said.
 * @param {object[]} talk - from talkReader
 * @param {number[]} found - the best first
 * @returns {object[][]} the best first
 */
export function passages(talk, found) {
    const out = [], taken = new Set();
    for (const at of found) {
        if (taken.has(at)) continue;
        const passage = [at - 1, at, at + 1].filter(i => talk[i]?.file === talk[at].file && !taken.has(i));
        passage.forEach(i => taken.add(i));
        out.push(passage.map(i => talk[i]));
    }
    return out;
}

/** The answers to questions about a bot's old talk. The talk is made ready to search once, and again when it has grown. */
export function pastTalk(read) {
    let have = null;
    return (about, now = Date.now()) => {
        const { talk, key } = read();
        if (!talk.length) return 'Nothing was said before what you still have in front of you.';
        if (have?.key !== key) have = { key, index: indexOf(talk.map(turn => turn.text)) };
        const found = passages(talk, find(have.index, about));
        if (!found.length) return `No earlier talk about "${about}" found. Try other words, such as a name or the thing itself.`;
        const asked = words(about), lines = ['From earlier talk, the best match first. Things may have changed since.'];
        let left = ALL_CHARS;
        for (const passage of found) {
            const said = passage.map(turn => (turn.role === 'assistant' ? `You: ${short(turn.text, asked)}` : short(turn.text, asked)));
            const text = [`[${ago(now - passage[0].time)}]`, ...said].join('\n');
            if (text.length > left && lines.length > 1) break;
            left -= text.length;
            lines.push(text);
        }
        return lines.join('\n');
    };
}

/** The command. */
export const pastTalkCommand = answer => ({
    name: '!pastTalk',
    description: 'Look up what was said before, in talk you no longer have in front of you: what a player asked for, told you or was promised, and what you answered. For blocks, chests and places use !recall if you have it.',
    params: { 'about': { type: 'string', description: 'A few words it was about, like "nether portal" or "Steve birthday".' } },
    perform: (agent, about) => answer(about),
});
