// SPDX-License-Identifier: CC0-1.0
// Where a result becomes something the model reads.
import { run } from '../framework/index.js';
import { newsFor } from './news.js';
import { RESULT } from './points.js';

const asIs = text => text;

/**
 * A result's words with lines added under them. A result with no words
 * (an action that had nothing to say) becomes the lines alone.
 * @param {string} text
 * @param {string[]} lines
 * @returns {string}
 */
export const withLines = (text, lines) => (text === '' ? lines : [text, ...lines]).join('\n');

/** A command's words, or a tool result (src/agent/tool_result.js), with `add` done to its words. Anything else comes back as it is. */
function reworded(result, add) {
    if (typeof result === 'string') return add(result);
    if (!result || typeof result !== 'object' || typeof result.text !== 'string') return result;
    const text = add(result.text);
    if (text === result.text) return result;
    return { ...result, text, ...(result.message === result.text ? { message: text } : {}) };
}

/**
 * A result as the model reads it: its words, with what the agent's modules add to them (the `RESULT` pipeline, points.js).
 * Call it where the result is handed to the model, once, and not for a result nobody reads.
 * @param {object} agent
 * @param {string|{text: string, message?: string}|any} result - a command's words, or a tool result
 * @returns {typeof result} the same kind of thing, with its words added to
 */
export const readByModel = (agent, result) => reworded(result, text => run(agent, RESULT, asIs, text));

/**
 * What a model is about to read, with the bot's news under it (news.js): a result after `readByModel`, or a message. Call it
 * once, where the words go into the conversation: what it adds, this reader is not told again.
 * @param {object} agent
 * @param {'brain'|'task'|'conversation'} reader
 * @param {string|{text: string, message?: string}|any} words
 * @returns {typeof words}
 */
export const withNews = (agent, reader, words) => reworded(words, text => withLines(text, newsFor(agent, reader, text)));
