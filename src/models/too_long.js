// SPDX-License-Identifier: CC0-1.0
// A conversation that is longer than the model takes: it is asked about with its older half left out, as the text
// requests of most providers do a turn at a time. The asker's own copy keeps all of it.

const SAYS_TOO_LONG = /context.?length|context window|prompt is too long|maximum number of tokens|request too large/i;

/** Whether a request was refused because it is too long. One turned away for its rate can speak of tokens too. */
const isTooLong = error => error?.status !== 429 && (error?.code === 'context_length_exceeded' || SAYS_TOO_LONG.test(error?.message ?? ''));

/**
 * The later half of a conversation, or null when there is no less to ask with. It starts at something said to the model,
 * so that no tool's result is without its call. A job's conversation has that only once, at its start: that turn is kept
 * then, and the rest starts at one of the model's own.
 */
function laterHalf(messages) {
    const half = Math.ceil(messages.length / 2);
    const from = role => messages.findIndex((turn, i) => i >= half && turn.role === role);
    if (from('user') !== -1) return messages.slice(from('user'));
    return messages[0]?.role === 'user' && from('assistant') > 1 ? [messages[0], ...messages.slice(from('assistant'))] : null;
}

/**
 * Asks with a conversation, and with half as much again and again while it is too long.
 * @param {object[]} messages
 * @param {(messages: object[]) => Promise<any>} ask
 */
export async function askShorterWhenTooLong(messages, ask) {
    for (;;) {
        try {
            return await ask(messages);
        } catch (error) {
            const shorter = isTooLong(error) ? laterHalf(messages) : null;
            if (!shorter || shorter.length >= messages.length) throw error;
            console.warn(`The conversation is too long for the model (${messages.length} turns). Asking with the last ${shorter.length}.`);
            messages = shorter;
        }
    }
}
