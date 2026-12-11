// SPDX-License-Identifier: CC0-1.0
// Runs side by side on one machine make a kept land one at a time (tests/helpers/seeded_land.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, utimesSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { holdLandLock } from './helpers/seeded_land.js';

const lockIn = t => {
    const dir = mkdtempSync(path.join(tmpdir(), 'land-lock-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return path.join(dir, 'seeded-land.making');
};

test('a second run waits while the first makes land, and goes on once it lets go', async t => {
    const lock = lockIn(t);
    const said = [];
    const letGoFirst = await holdLandLock(() => {}, { lock, pollMs: 10 });
    let second = null;
    const waiting = holdLandLock(line => said.push(line), { lock, pollMs: 10 }).then(letGo => { second = letGo; });
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.equal(second, null, 'still waiting');
    assert.deepEqual(said, [{ waiting: 'another run on this machine is making land' }], 'said once');
    letGoFirst();
    await waiting;
    assert.equal(typeof second, 'function');
    second();
    assert.equal(existsSync(lock), false);
});

test('a lock left by a run that stopped is taken over once it is stale', async t => {
    const lock = lockIn(t);
    mkdirSync(lock);
    const old = (Date.now() - 2 * 60 * 60 * 1000) / 1000;
    utimesSync(lock, old, old);
    const letGo = await holdLandLock(() => {}, { lock, pollMs: 10, staleMs: 60 * 60 * 1000 });
    assert.equal(existsSync(lock), true);
    letGo();
});
