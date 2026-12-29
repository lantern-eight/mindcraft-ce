// SPDX-License-Identifier: CC0-1.0
import { withoutThinking } from './thinking.js';

/**
 * Return only a Qwen message's final assistant content.
 *
 * Qwen reasoning can appear inside <think> tags in message.content or in a
 * separate reasoning_content field. The separate field is intentionally never
 * used: private reasoning must not become executable Mindcraft instructions.
 *
 * Some serving templates include the opening <think> token in the prompt, so
 * generated content may contain the reasoning followed only by </think>.
 *
 * @param {object} message OpenAI-compatible assistant message.
 * @returns {string} Final assistant content, or an empty string if none exists.
 */
export function extractQwenFinalAnswer(message) {
    const raw = message?.content;
    let content = '';

    if (typeof raw === 'string') {
        content = raw;
    } else if (Array.isArray(raw)) {
        content = raw
            .filter(part => part && (part.type === 'text' || part.type === 'output_text'))
            .map(part => typeof part.text === 'string' ? part.text : '')
            .join('');
    }

    return withoutThinking(content).trim();
}

// OpenAI's o-series reasoning models (o1, o3, o4-mini, ...), and GPT-5 and every later GPT, reject a stop sequence.
// The family is matched as a whole part of the name, at its start or after a provider prefix ("openai/gpt-5",
// "azure:o3-mini"), so other models whose names hold the same letters or digits ("qwen2.5", "gemini-2.5-flash",
// "yolo3", Azure's "gpt-35-turbo") still get theirs.
const NO_STOP_SEQUENCE = /(?:^|[/:])(?:o\d+|gpt-(?:[5-9]|[12]\d))(?:[-.:/]|$)/i;

/** Whether an OpenAI model refuses a request that has a stop sequence, by its name. */
export function refusesStopSequence(model) {
    return NO_STOP_SEQUENCE.test(model ?? '');
}

/**
 * A reply up to where a stop sequence would have ended it, for a request that was sent without one.
 * @param {string|null} reply
 * @param {string|string[]} stop - one stop sequence, or several
 */
export function cutAtStopSequence(reply, stop) {
    if (typeof reply !== 'string') return reply;
    const ends = [stop].flat().filter(Boolean).map(sequence => reply.indexOf(sequence)).filter(at => at !== -1);
    return ends.length ? reply.slice(0, Math.min(...ends)) : reply;
}

// How much an OpenAI model reasons is `reasoning_effort` on chat completions and `reasoning: { effort }` on responses,
// which also has other names for a reply's length and for how much is said in it. Each endpoint refuses the other's
// names, and a profile may have either's.

/** A profile's params as chat completions takes them. */
export function chatParams(params) {
    const { reasoning, ...rest } = params ?? {};
    return reasoning?.effort === undefined ? { ...params } : { reasoning_effort: reasoning.effort, ...rest };
}

/** A profile's params as responses takes them. */
export function responsesParams(params) {
    const { reasoning_effort: effort, max_tokens: length, max_completion_tokens: limit = length, verbosity, ...rest } = params ?? {};
    return {
        ...(limit === undefined ? {} : { max_output_tokens: limit }), ...rest,
        ...(effort === undefined ? {} : { reasoning: { effort, ...rest.reasoning } }),
        ...(verbosity === undefined ? {} : { text: { verbosity, ...rest.text } }),
    };
}
