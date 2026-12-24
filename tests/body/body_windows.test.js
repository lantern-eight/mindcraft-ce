// SPDX-License-Identifier: CC0-1.0
// An open container's withdraw and deposit run through their pipelines (src/agent/body/windows.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Refusal } from '../../src/agent/framework/index.js';
import { DEPOSIT, WITHDRAW } from '../../src/agent/body/points.js';
import { runWindowMoves } from '../../src/agent/body/windows.js';
import { attach } from '../helpers/attach.js';

function openWindow(moved = []) {
    return { moved, async withdraw(...args) { moved.push(['out', this === undefined ? null : this.moved === moved, ...args]); return 'took'; } };
}

test('a window\'s moves go through whoever stands there, are handed the window, and are its own again after', async () => {
    const bot = {}, window = openWindow(), told = [];
    runWindowMoves(bot, window);
    assert.equal(await window.withdraw(1, null, 5), 'took', 'with nobody there, and no kernel, it is the call itself');
    assert.equal(window.deposit, undefined, 'a method the window lacks is not made up');
    const piece = attach(bot, ctx => {
        ctx.intercept(WITHDRAW, 'protect', (next, open, type, metadata, count) => {
            assert.equal(open, window);
            if (count > 5) throw new Refusal('too many');
            return next(open, type, metadata, count - 1);
        });
        ctx.observe(WITHDRAW, ({ outcome }) => { told.push(outcome); });
        return { stop: ctx.stop };
    });
    await window.withdraw(1, null, 5);
    await assert.rejects(window.withdraw(1, null, 6), /too many/);
    piece.stop();
    await window.withdraw(1, null, 6);
    assert.deepEqual(window.moved, [['out', true, 1, null, 5], ['out', true, 1, null, 4], ['out', true, 1, null, 6]]);
    assert.deepEqual(told, ['done', 'refused']);
});

test('a window handed in again is wrapped once, so a move is asked about once', async () => {
    const bot = {}, moved = [];
    const window = { deposit: async count => { moved.push(count); } };
    let asked = 0;
    attach(bot, ctx => { ctx.intercept(DEPOSIT, 'protect', (next, ...args) => { asked++; return next(...args); }); });
    runWindowMoves(bot, window);
    runWindowMoves(bot, window);
    await window.deposit(3);
    assert.deepEqual([asked, moved], [1, [3]]);
});
