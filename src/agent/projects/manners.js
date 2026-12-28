// SPDX-License-Identifier: CC0-1.0
// What a bot leaves unsaid about a part of the shared project list that a person has. The MindServer has one bot ask them,
// once, when they have had it for long (board.js). Beyond that every bot with a free moment would ask too, or offer its help,
// each only once and all of them together over and over.
import { tellingWords } from '../../utils/telling_words.js';

const ASKS = /\?|\bi(?:'ll|'d| can| could| will)?\s+(?:also\s+|still\s+)?(?:be\s+)?(?:can\s+)?(?:go|start|chop|mine|get|gather|help|take|do|grab|happy)\b|\bwant (?:me|a hand|some help)\b|\bif you(?:'d)? (?:want|like|prefer)\b|\bsay the word\b|\blet me know\b|\b(?:shall|should|can|could) (?:i|we)\b|\bhappy to\b|\btell me (?:where|how|if|when|what)\b|\bstill (?:need|missing|waiting|short|to go|left)\b/i;

/** Whether words are about a part: they name its item, or most of what it says. */
function isAbout(sentence, part) {
    const words = tellingWords(sentence);
    if (part.item) return [...tellingWords(part.item.split('_').at(-1))].some(word => words.has(word));
    const its = [...tellingWords(part.text)];
    return its.length > 0 && its.filter(word => words.has(word)).length > its.length / 2;
}

/**
 * Takes out of a line what asks a person about a part of theirs or offers to do it, from where it comes to that part.
 * @param {string} line
 * @param {object[]} parts - the parts people have, but for one the bot is to ask about
 * @returns {{rest: string, part: object}|null} `rest`: what is left to say, '' for nothing; null when the line may go as it is
 */
export function withoutAsking(line, parts) {
    const sentences = String(line).trim().split(/(?<=[.!?])\s+/);
    for (const part of parts) {
        const from = sentences.findIndex(sentence => isAbout(sentence, part));
        if (from >= 0 && ASKS.test(sentences.slice(from).join(' '))) return { rest: sentences.slice(0, from).join(' '), part };
    }
    return null;
}
