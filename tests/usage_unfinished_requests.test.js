// SPDX-License-Identifier: CC0-1.0
// A request that was cancelled or failed gives no usage. It is charged like the dearest finished request of its
// model, and never stops the budget from being kept: only a model whose replies carry no price or no counts does.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { normalizeUsage, UsageMeter } from '../src/models/usage.js';
import { tempDir } from './helpers/temp_dir.js';

const reply = (cost, input = 10, output = 5) => ({ usage: { input_tokens: input, output_tokens: output, ...(cost == null ? {} : { cost }) } });
const cancelled = () => new Error('Request cancelled');
const refused = status => Object.assign(new Error(`HTTP ${status}`), { status });

/** A model that answers each request with the next thing in line: a reply, or an error to throw. */
function model(meter, line, pricing = null) {
    const provider = { sendRequest() {
        const next = line.shift();
        return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    } };
    return meter.instrument(provider, pricing);
}
const failing = async request => { await assert.rejects(request); };

test('a cancelled request is charged like the dearest finished one, and the next goes out', async () => {
    const meter = new UsageMeter({ usd_per_session: 1, usd_per_day: 1 });
    const provider = model(meter, [reply(0.1), reply(0.2), cancelled(), reply(0.1)]);
    await provider.sendRequest();
    await provider.sendRequest();
    await failing(provider.sendRequest());
    await provider.sendRequest();
    assert.equal(meter.sessionCost.toFixed(2), '0.60');
    assert.equal(meter.dayCost.toFixed(2), '0.60');
    assert.equal(meter.snapshot().unpriced_calls, 0);
    assert.equal(meter.snapshot().estimated_calls, 1);
});

test('a request cancelled before any has finished is charged once one has', async () => {
    const meter = new UsageMeter({ usd_per_session: 1 });
    const provider = model(meter, [cancelled(), reply(0.25)]);
    await failing(provider.sendRequest());
    assert.equal(meter.sessionCost, 0);
    await provider.sendRequest();
    assert.equal(meter.sessionCost, 0.5);
});

test('configured rates price it the same way', async () => {
    const meter = new UsageMeter({ usd_per_session: 100 });
    const provider = model(meter, [reply(null, 1000000, 500000), cancelled()], { input_per_million: 1, output_per_million: 2 });
    await provider.sendRequest();
    await failing(provider.sendRequest());
    assert.equal(meter.sessionCost, 4);
});

test('requests given up on count against a budget: they can use it up', async () => {
    const meter = new UsageMeter({ usd_per_session: 0.3 });
    const provider = model(meter, [reply(0.15), cancelled(), reply(0.1)]);
    await provider.sendRequest();
    await failing(provider.sendRequest());
    await assert.rejects(provider.sendRequest(), { code: 'budget_exhausted' });
});

test('a request the provider turned away ran no model, so it costs nothing', async () => {
    const meter = new UsageMeter({ usd_per_session: 1, tokens_per_hour: 100 });
    const provider = model(meter, [reply(0.1), refused(429), refused(400), reply(0.1)]);
    await provider.sendRequest();
    await failing(provider.sendRequest());
    await failing(provider.sendRequest());
    await provider.sendRequest();
    assert.equal(meter.sessionCost, 0.2);
    assert.equal(meter.snapshot().tokens_last_hour, 30);
    assert.equal(meter.snapshot().calls, 4);
});

test('tokens are estimated the same way, for a cancelled request and for a reply that left them out', async () => {
    const meter = new UsageMeter({ tokens_per_hour: 100 });
    const provider = model(meter, [reply(null, 20, 10), cancelled(), { text: 'no counts' }, reply(null, 20, 10)]);
    await provider.sendRequest();
    await failing(provider.sendRequest());
    await provider.sendRequest();
    assert.equal(meter.snapshot().tokens_last_hour, 90);
    await provider.sendRequest();
    await assert.rejects(provider.sendRequest(), { code: 'budget_exhausted' });
});

test('one model\'s prices say nothing of another\'s: a finished reply with no price still stops a USD budget', async () => {
    const meter = new UsageMeter({ usd_per_session: 1 });
    await model(meter, [reply(0.1)]).sendRequest();
    const unpriced = model(meter, [reply(null), reply(null)]);
    await unpriced.sendRequest();
    await assert.rejects(unpriced.sendRequest(), { code: 'budget_unpriced' });
});

test('a finished reply without a price is estimated once its model is known to give one', async () => {
    const meter = new UsageMeter({ usd_per_day: 1 });
    const provider = model(meter, [reply(0.2), reply(null), reply(0.1)]);
    await provider.sendRequest();
    await provider.sendRequest();
    await provider.sendRequest();
    assert.equal(meter.dayCost, 0.5);
});

test('with no limit set, nothing waits for a price that may never come', async () => {
    const meter = new UsageMeter();
    const provider = model(meter, [reply(null), reply(null), cancelled()]);
    await provider.sendRequest();
    await provider.sendRequest();
    await failing(provider.sendRequest());
    assert.deepEqual([...meter.rates.values()].map(rates => rates.open.length), [0]);
    assert.equal(meter.snapshot().unpriced_calls, 2);
});

test('a budget that a cancelled request could not lock is not locked after a restart either', async () => {
    const file = path.join(tempDir('ce-usage-unfinished-'), 'usage.json');
    await failing(model(new UsageMeter({ usd_per_day: 1, tokens_per_hour: 100 }, { file }), [cancelled()]).sendRequest());
    assert.doesNotThrow(() => new UsageMeter({ usd_per_day: 1, tokens_per_hour: 100 }, { file }).assertAvailable());
});

test('a limit that was reached lets go when it is raised or taken away by hand', async () => {
    for (const limits of [{ usd_per_session: 1.1 }, { usd_per_session: null }, {}]) {
        const meter = new UsageMeter({ usd_per_session: 1 });
        await model(meter, [reply(1)]).sendRequest();
        assert.equal(meter.available(), false);
        meter.setLimits(limits);
        assert.equal(meter.available(), !('usd_per_session' in limits) ? false : true, JSON.stringify(limits));
        assert.equal(meter.snapshot().state, 'usd_per_session' in limits ? 'ok' : 'paused');
    }
});

test('what Gemini thought counts as output', () => {
    assert.equal(normalizeUsage({ usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 3, thoughtsTokenCount: 40 } }).output, 43);
});
