// SPDX-License-Identifier: CC0-1.0
// Before a usage limit is reached the bot gets somewhere safe, and what is left is for answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLastOfIt } from '../../src/agent/budget/last_of_it.js';
import { BudgetNotices } from '../../src/agent/budget/index.js';
import { UsageMeter } from '../../src/models/usage.js';

const MINUTE = 60_000;
function world({ limits = { usd_per_day: 1 }, needed = true, free = true } = {}) {
    let now = new Date(2026, 0, 5, 14, 0).getTime();
    const did = [], said = [], at = { safe: false, free };
    const usage = new UsageMeter(limits, { now: () => now });
    const last = createLastOfIt({ usage, now: () => now, free: () => at.free,
        place: () => ({ needed: () => needed, safe: () => at.safe, go: () => did.push('go'), over: () => did.push('over') }) });
    const notices = new BudgetNotices(usage, text => said.push(text), () => [], () => now);
    const pass = (minutes, usdEach = 0) => {
        for (let i = 0; i < minutes * 6; i++) {
            now += MINUTE / 6;
            if (usdEach && i % 6 === 0) usage.record({ usage: { input_tokens: 10, output_tokens: 1, cost: usdEach } });
            last.look(); notices.check();
        }
    };
    const job = () => usage.run('task', () => usage.assertAvailable());
    return { usage, last, pass, did, said, at, job };
}

test('some minutes before a limit is reached jobs end, the bot gets safe and says so once', () => {
    const { usage, pass, did, said, at, job } = world();
    pass(93, 0.01);
    assert.deepEqual(did, [], 'enough left');
    assert.doesNotThrow(job);
    pass(3, 0.01);
    assert.ok(did.length && did.every(what => what === 'go'), did.join());
    const tries = did.length;
    assert.throws(job, error => error.code === 'budget_exhausted');
    assert.doesNotThrow(() => usage.run('brain', () => usage.assertAvailable()), 'an answer goes out');
    assert.equal(usage.available(), false, 'and nothing of its own accord');
    at.safe = true;
    pass(10, 0.01); // the answers use up the rest
    assert.throws(() => usage.assertAvailable());
    const pausing = said.filter(text => /pausing/.test(text));
    assert.equal(pausing.length, 1, said.join(' | '));
    assert.match(pausing[0], /nearly used up my usage limit for today, so I'm getting somewhere safe and pausing for about \d+ hours/);
    assert.equal(did.length, tries, 'safe, it stays there');
});

test('it tries again while it is not safe, less and less often, and comes out once there is room', () => {
    const { usage, pass: go, did: tries, at: place } = world({ limits: { tokens_per_hour: 1000 } });
    for (let i = 0; i < 199; i++) usage.record({ usage: { input_tokens: 5, output_tokens: 0 } });
    go(4);
    assert.equal(tries.length, 3, 'at once, after one minute and after two more');
    place.safe = true;
    go(50);
    assert.equal(tries.length, 3);
    go(10);
    assert.deepEqual(tries.slice(3), ['over']);
});

test('a limit set anew is used to its end, and where nothing can hurt the bot no rest is kept', () => {
    const { usage, pass, did, job } = world();
    usage.record({ usage: { input_tokens: 1, output_tokens: 1, cost: 0.995 } });
    pass(1);
    assert.throws(job);
    usage.setLimits({ usd_per_day: 1.0001 });
    pass(1);
    assert.doesNotThrow(job, 'whoever set it wants it used');
    assert.deepEqual(did, ['go', 'over']);
    const peaceful = world({ needed: false });
    peaceful.usage.record({ usage: { input_tokens: 1, output_tokens: 1, cost: 0.995 } });
    peaceful.pass(1);
    assert.doesNotThrow(peaceful.job);
});

test('what a player has the bot do without a model goes on until it is over', () => {
    const { usage, pass, did, at } = world({ free: false });
    usage.record({ usage: { input_tokens: 1, output_tokens: 1, cost: 0.995 } });
    pass(5);
    assert.deepEqual(did, []);
    at.free = true;
    pass(1);
    assert.deepEqual(did, ['go']);
});
