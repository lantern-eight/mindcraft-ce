// SPDX-License-Identifier: CC0-1.0
// Questions to a server's console: each gets its own answer, however many are asked at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { consoleQuestions } from './helpers/console_questions.js';

// A console that answers a line a little after it is written, in words that do not say which line it was.
function slowConsole(answerTo) {
    let log = '';
    return {
        log: () => log,
        send: async line => { setTimeout(() => { const said = answerTo(line); if (said) log += `${said}\n`; }, 10); await delay(2); },
        waitFor: async (check, timeoutMs, detail) => {
            for (const started = Date.now(); !check(); await delay(2)) if (Date.now() - started > timeoutMs) throw new Error(`Timed out: ${detail()}`);
        },
    };
}

test('questions asked together each get their own answer', async () => {
    const ask = consoleQuestions(slowConsole(line => (line === 'is 1 stone' ? 'Test passed' : 'Test failed')));
    const answers = await Promise.all([1, 2, 3, 1, 4].map(async n => (await ask(`is ${n} stone`, /Test (passed|failed)/))[1]));
    assert.deepEqual(answers, ['passed', 'failed', 'failed', 'passed', 'failed']);
});

test('a question without an answer says which it was, and does not hold up the next', async () => {
    const ask = consoleQuestions({ ...slowConsole(line => (line === 'silent' ? null : 'Test passed')), timeoutMs: 60 });
    const silent = ask('silent', /Test (passed|failed)/), next = ask('is 1 stone', /Test (passed|failed)/);
    await assert.rejects(silent, /no answer to "silent"/);
    assert.equal((await next)[1], 'passed');
});
