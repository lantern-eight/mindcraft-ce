// SPDX-License-Identifier: CC0-1.0
// Making one step of a live scene many times (tests/helpers/step_repeat.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { repeated, repeatsAsked } from './helpers/step_repeat.js';

test('a step is made once unless --repeat= says how often', () => {
    assert.equal(repeatsAsked(['node', 'x.js']), 1);
    assert.equal(repeatsAsked(['node', 'x.js', '--repeat=12']), 12);
    for (const bad of ['0', '1.5', 'many', '']) assert.throws(() => repeatsAsked([`--repeat=${bad}`]), /whole number/, bad);
});

test('made once, a step returns or throws what it did itself', async () => {
    assert.deepEqual(await repeated(async () => ({ seen: 3 }), { times: 1 }), { seen: 3 });
    await assert.rejects(repeated(async () => { throw new Error('no dirt'); }, { times: 1 }), { message: 'no dirt' });
});

test('made many times, every try is made though some fail, and it says how many passed and how each failed', async () => {
    let made = 0;
    assert.deepEqual(await repeated(async () => ({ made: ++made }), { times: 4 }), { made: 4, tries: { made: 4, passed: 4 } }, 'with what the last try returned');
    assert.equal(made, 4);
    await assert.rejects(repeated(async () => { if (++made % 2) throw new Error(`fell at ${made}`); }, { times: 4 }), error => {
        assert.deepEqual(error.tries, { made: 4, passed: 2 });
        assert.match(error.message, /passed 2 of 4 times\. try 1: fell at 5 \| try 3: fell at 7/);
        return true;
    });
    assert.equal(made, 8);
});

test('with an account of what the bot did, a failed try tells its own, from where that try began', async () => {
    let lines = [], made = 0;
    const trace = { start: () => { lines = []; }, text: () => ` what happened: ${lines.join('; ')}` };
    const step = async () => { lines.push(`walked ${++made}`); if (made === 2) throw new Error('fell'); return { made }; };
    await assert.rejects(repeated(step, { times: 3, trace }), { message: 'passed 2 of 3 times. try 2: fell what happened: walked 2' });
    made = 1;
    await assert.rejects(repeated(step, { times: 1, trace }), { message: 'fell what happened: walked 2' }, 'made once too');
});
