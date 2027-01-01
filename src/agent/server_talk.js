// SPDX-License-Identifier: CC0-1.0
// What a module says to the MindServer over the agent's socket: a question that is answered or refused, and how things
// stand with the bot, told whenever that changes.
const ANSWER_MS = 5000;

/**
 * Asks the MindServer for something.
 * @param {object} socket
 * @param {string} event
 * @param {object} given
 * @param {{what?: string}} [options] - `what`: who is said not to have answered
 * @returns {Promise<object>} its answer; rejected with what it refuses (`{error}`), or when none comes
 */
export function askServer(socket, event, given, { what = 'The MindServer' } = {}) {
    return new Promise((resolve, reject) => {
        const waiting = setTimeout(() => reject(new Error(`${what} did not answer`)), ANSWER_MS);
        waiting.unref?.();
        socket.emit(event, given, answer => { clearTimeout(waiting); if (answer?.error) reject(new Error(answer.error)); else resolve(answer ?? {}); });
    });
}

/**
 * Hands on what it is given only when that reads otherwise than the last time, or so long after it.
 * @param {(given: object) => void} tell
 * @param {{againMs?: number}} [options]
 * @returns {(given: object, how?: {anew?: boolean}) => void} `anew`: it has something in it that happened since, and is handed on however it reads
 */
export function onChange(tell, { againMs = Infinity } = {}) {
    let last = null, at = -Infinity;
    return (given, { anew = false } = {}) => {
        const written = JSON.stringify(given), now = Date.now();
        if (!anew && written === last && now - at < againMs) return;
        last = written;
        at = now;
        tell(given);
    };
}
