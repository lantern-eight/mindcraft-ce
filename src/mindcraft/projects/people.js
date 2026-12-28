// SPDX-License-Identifier: CC0-1.0
// What a person says of the shared project list in chat, told from the words alone: "I'll get the wood", "I'm done",
// "you do it". Only what is plain, in English: it is acted on at once, before a bot reaches for the same part, and the
// rest is for the bots' models, which hear the same line.
import { partMeant } from './board.js';

const START = /^(?:(?:ok(?:ay)?|sure|alright|yes|yeah|yep|fine|great|hey|well|no|and|then|so)\s+)+/;
const TAKE = [/^(?:i'?ll|i will|i'?m (?:going to|gonna)|let me|i can|i want to|i'?d like to)\s+(?:go\s+)?(?:and\s+)?(?:get|do|take|handle|bring|gather|collect|build|make|mine|chop|find|grab|fetch|craft|cook|bake|cover|dig|plant|farm|harvest|hunt|kill|shear|smelt|place|lay|fish for|look for|start on|work on)\s+(.+)$/,
    /^leave\s+(.+?)\s+to me$/, /^(.+?)\s+(?:is|are) mine$/];
const DONE = [/^(?:i'?m|i am|all|it'?s|that'?s)?\s*(?:done|finished)(?:\s+(?:with|getting|gathering|building|making)\s+(.+))?$/, /^i(?:'?ve| have)?\s+(?:finished|got all)\s+(.+)$/, /^(.+?)\s+(?:is|are)\s+(?:all\s+)?(?:done|finished|ready)$/];
const GIVE = [/^(?:can |could |would |will )?you (?:can |could )?(?:do|take|get|finish|have|handle)\s+(.+)$/, /^i (?:can'?t|cannot|won'?t|don'?t want to)\s+(?:do|get|take|finish|handle)\s+(.+)$/, /^(?:somebody|someone|anyone) else (?:can )?(?:do|take|get)\s+(.+)$/];
const IT = /^(?:it|that|this|mine|my (?:part|one|bit))$/;

const first = (patterns, clause) => { for (const pattern of patterns) { const match = clause.match(pattern); if (match) return match[1] ?? ''; } return null; };

/**
 * What a line says, clause by clause.
 * @param {string} text
 * @returns {{does: 'take'|'done'|'give', words: string}[]} `words`: what it is about, '' or "it" when it doesn't say
 */
export function readWords(text) {
    return String(text ?? '').toLowerCase().replace(/[’`]/g, '\'').split(/[.,;!?\n]+|\s+(?:and|but|then)\s+(?=(?:i|you|let|leave)\b)/).flatMap(clause => {
        const words = clause.trim().replace(START, '').trim();
        if (!words) return [];
        for (const [does, patterns] of [['done', DONE], ['give', GIVE], ['take', TAKE]]) {
            const about = first(patterns, words);
            if (about || (about === '' && does === 'done')) return [{ does, words: about.trim() }];
        }
        return [];
    });
}

/**
 * Does on a board what somebody said, where it is plain which part is meant.
 * @param {object} board - createBoard's
 * @param {string} who
 * @param {string} text
 * @returns {{does: string, project: object, part: object, last?: boolean}[]} what was changed
 */
export function heard(board, who, text) {
    const changed = [];
    for (const { does, words } of readWords(text)) {
        const parts = board.projects.filter(project => !project.closedAt).flatMap(project => project.parts).filter(part => part.state !== 'done');
        const theirs = parts.filter(part => part.person && part.who?.toLowerCase() === who.toLowerCase());
        const vague = !words || IT.test(words);
        if (does === 'take') {
            const part = vague ? null : partMeant(parts.filter(part => !theirs.includes(part)), words);
            if (part && !part.person) { const { taken, project } = board.claim(part.key, who, { person: true }); if (taken) changed.push({ does, project, part }); }
            continue;
        }
        const part = vague ? (theirs.length === 1 ? theirs[0] : null) : partMeant(theirs, words);
        if (!part) continue;
        changed.push({ does, ...(does === 'done' ? board.done(part.key, who, { trusted: true, how: part.item ? `${who} said so` : '' }) : board.release(part.key, who, { why: `${who} leaves it to you` })) });
    }
    return changed;
}
