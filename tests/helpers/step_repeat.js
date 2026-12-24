// SPDX-License-Identifier: CC0-1.0
// Making one step of a live scene many times in a run (--repeat=), for a bug that comes and goes: a step that
// fails twice in twelve passes most runs, and a run is mostly its server starting and the bot joining.
//
// The step is made again on the ground the last try left, so it has to be one that builds what it needs before it
// starts, as most do. Name the step to the script as well (--only=): every step it runs is made that often.

/** How many times a run makes each step: --repeat=, or once. */
export function repeatsAsked(argv = process.argv) {
    const asked = argv.find(a => a.startsWith('--repeat='))?.slice('--repeat='.length);
    if (asked === undefined) return 1;
    const times = Number(asked);
    if (!Number.isInteger(times) || times < 1) throw new Error(`--repeat= takes a whole number of times, 1 or more, not "${asked}"`);
    return times;
}

/**
 * Makes a step the number of times asked for. A failed try doesn't stop the rest: what is wanted is how often it
 * fails, and each way it did.
 * @param {() => Promise<object|void>} fn - the step's own work, which throws when it fails
 * @param {{times?: number, trace?: {start: () => void, text: () => string}}} [options] - `trace`: the account of what
 *   the bot did (tests/live/trace.js). It begins anew with each try, and a try that fails tells its own
 * @returns {Promise<object|void>} what the step returned the last time, and made more than once, `tries`: how many
 *   were made and passed
 * @throws once, after the last try, when any failed: the error has the same `tries`, and says each failure
 */
export async function repeated(fn, { times = repeatsAsked(), trace = null } = {}) {
    const once = async () => {
        trace?.start();
        try { return await fn(); } catch (error) {
            if (trace && error instanceof Error) error.message += trace.text();
            throw error;
        }
    };
    if (times === 1) return once();
    const failures = [];
    let last;
    for (let n = 1; n <= times; n++) {
        try { last = await once(); } catch (error) { failures.push(`try ${n}: ${error.message}`); }
    }
    const tries = { made: times, passed: times - failures.length };
    if (!failures.length) return { ...last, tries };
    throw Object.assign(new Error(`passed ${tries.passed} of ${times} times. ${failures.join(' | ')}`), { tries });
}

/** Prints a failed step as a line of its own, by its name, and throws on: for a script that stops at its first. */
export function failedStep(name, error) {
    console.log(JSON.stringify({ name, status: 'failed', ...(error.tries ? { tries: error.tries } : {}), error: error.message }));
    throw error;
}
