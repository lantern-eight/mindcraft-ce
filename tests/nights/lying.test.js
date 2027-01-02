// SPDX-License-Identifier: CC0-1.0
// A bot in a bed while the night goes on: got up when mobs can come at it, and left lying otherwise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stoodUp, watchLying } from '../../src/agent/nights/lying.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function lie({ exposed = () => true, goesOn, wake, liesMs = 40, ms = 120, change = () => {} } = {}) {
    let woken = 0;
    const bot = { isSleeping: true, interrupt_code: false, wake: wake ?? (() => { woken++; bot.isSleeping = false; return Promise.resolve(); }) };
    const watch = watchLying(bot, { exposed, goesOn, liesMs, lookMs: 5 });
    change(bot, watch);
    await wait(ms);
    watch.over();
    return { gotUp: watch.gotUp, woken };
}

test('the night goes on and the bed is in the open: it is got up, once', async () => assert.deepEqual(await lie(), { gotUp: true, woken: 1 }));
test('not before the others had time to lie down', async () => assert.deepEqual(await lie({ liesMs: 5000 }), { gotUp: false, woken: 0 }));
test('not where nothing can come at it', async () => assert.deepEqual(await lie({ exposed: () => false }), { gotUp: false, woken: 0 }));
test('not once the bot was told something else', async () => assert.deepEqual(await lie({ change: bot => { bot.interrupt_code = true; } }), { gotUp: false, woken: 0 }));
test('what to do about a night that goes on is asked once, wherever the bot lies', async () => {
    for (const exposed of [true, false]) {
        let asked = 0;
        await lie({ exposed: () => exposed, goesOn: () => { asked++; } });
        assert.equal(asked, 1);
    }
    await lie({ liesMs: 5000, goesOn: () => assert.fail('the night was skipped in time') });
});
test('not once the watch is over', async () => assert.deepEqual(await lie({ change: (_bot, watch) => watch.over() }), { gotUp: false, woken: 0 }));
test('a bot that would not get up has not been got up', async () => assert.equal((await lie({ ms: 42, liesMs: 30, lookMs: 5, wake: () => Promise.reject(new Error('no')) })).gotUp, false));

test('it goes on once it stands beside the bed, or after a while all the same', async () => {
    let looks = 0;
    await stoodUp(() => ++looks < 4, { lookMs: 1 });
    assert.equal(looks, 4);
    await stoodUp(() => true, { withinMs: 5, lookMs: 1 });
});
