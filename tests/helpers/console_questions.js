// SPDX-License-Identifier: CC0-1.0
// Questions to a server's console, one at a time. An answer such as "Test passed" does not say which question it
// belongs to, so a question is sent only once the one before it has its answer: whoever asks, in whatever order,
// the first answer in the log after a question is that question's own.

/**
 * @param {object} console
 * @param {() => string} console.log - the server's whole log so far
 * @param {(line: string) => Promise<void>} console.send - writes a line on the console
 * @param {(check: () => boolean, timeoutMs: number, detail: () => string) => Promise<void>} console.waitFor -
 *     waits until `check` holds, and throws with `detail` when it does not in time
 * @param {number} [console.timeoutMs] - how long one answer may take
 * @returns {(line: string, answer: RegExp) => Promise<RegExpMatchArray>} asks `line` and gives the match of
 *     `answer` in what the server said to it. A question that gets no answer throws, and the next is still asked
 */
export function consoleQuestions({ log, send, waitFor, timeoutMs = 5000 }) {
    let last = Promise.resolve();
    return (line, answer) => {
        const asked = last.then(async () => {
            const mark = log().length;
            await send(line);
            await waitFor(() => answer.test(log().slice(mark)), timeoutMs, () => `no answer to "${line}": ${log().slice(mark)}`);
            return log().slice(mark).match(answer);
        });
        last = asked.catch(() => {});
        return asked;
    };
}
