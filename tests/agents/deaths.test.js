// SPDX-License-Identifier: CC0-1.0
// What is told of a death, by when the server says what it was of.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Deaths } from '../../src/agent/agents/deaths.js';

function run(t) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
    const told = [], deaths = new Deaths(what => told.push(what.notes));
    return { told, deaths, pass: ms => t.mock.timers.tick(ms) };
}

test('what the server says just before or after the death is told with it', t => {
    const { told, deaths, pass } = run(t);
    deaths.note('slain by Zombie'); pass(100); deaths.died(null); pass(500); deaths.respawned(); pass(5000);
    deaths.died(null); deaths.respawned(); pass(500); deaths.note('fell'); pass(5000);
    assert.deepEqual(told, [['slain by Zombie'], ['fell']]);
});

test('what comes after a death was told is not taken for the next one\'s', t => {
    const { told, deaths, pass } = run(t);
    deaths.died(null); deaths.respawned(); pass(6000); deaths.note('late'); pass(60_000);
    deaths.died(null); deaths.respawned(); pass(6000);
    deaths.note('late again'); pass(60_000);
    deaths.note('drowned'); deaths.died(null); deaths.respawned(); pass(6000);
    assert.deepEqual(told, [[], [], ['drowned']]);
});
