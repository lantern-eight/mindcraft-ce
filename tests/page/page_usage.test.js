// SPDX-License-Identifier: CC0-1.0
// The usage limits from the MindServer page: shown beside what was used, changed while the bot runs
// (src/agent/page/limits.js), and kept by the MindServer for the bot's next start.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAlone } from '../../src/agent/framework/index.js';
import pageControls from '../../src/agent/page/index.js';
import { answerPage, pageStateOf } from '../../src/agent/page/points.js';
import { UsageMeter } from '../../src/models/usage.js';
import { pageServer } from '../helpers/page_server.js';
import { panels, text } from '../helpers/panels.js';

test('a raised limit lets the bot\'s next request out, and is handed on to be kept', async () => {
    const usage = new UsageMeter({ usd_per_day: 1, usd_per_session: null });
    usage.record({ usage: { cost: 1.5, prompt_tokens: 10 } });
    assert.equal(usage.available(), false);
    const agent = { name: 'Andy', bot: {}, prompter: { usage, profile: {} } }, kept = [];
    runAlone(pageControls, agent, { config: {}, keep: (...args) => kept.push(args) });
    assert.deepEqual(pageStateOf(agent).usage_limits, { usd_per_session: null, usd_per_day: 1, tokens_per_hour: null });
    assert.deepEqual(await answerPage(agent, 'usage_limits', { usd_per_day: 5, tokens_per_hour: null }), { result: { usd_per_session: null, usd_per_day: 5, tokens_per_hour: null } });
    assert.equal(usage.available(), true);
    assert.deepEqual(kept, [['usage_budget', { usd_per_day: 5, usd_per_session: null, tokens_per_hour: null }]]);
    for (const wrong of [-1, '5', NaN]) assert.match((await answerPage(agent, 'usage_limits', { usd_per_day: wrong })).error, /a number from 0 up/);
    assert.equal(usage.config.usd_per_day, 5);
});

test('the MindServer keeps a changed limit where the bot will read it, and no other setting', async t => {
    const server = await pageServer(t);
    const page = await server.page();
    for (const [name, profile] of [['Andy', {}], ['Bea', { usage_budget: { usd_per_day: 1 } }]]) {
        const bot = await server.bot(name, { profile });
        bot.emit('setting-changed', 'usage_budget', { usd_per_day: 3 });
        bot.emit('setting-changed', 'host', { evil: true });
        await bot.ask('get-settings', name); // what the bot sent before this has been taken in
        const { settings } = await page.ask('get-settings', name);
        assert.deepEqual((name === 'Bea' ? settings.profile : settings).usage_budget, { usd_per_day: 3 });
        assert.equal(typeof settings.host, 'string');
    }
});

test('what was used is shown beside its limit, and requests with no price are told of', () => {
    const scope = { LIMIT_FIELDS: [{ key: 'usd_per_day', label: 'Today', unit: '$', used: u => u.day_cost_usd }, { key: 'tokens_per_hour', label: 'Tokens', unit: '', used: u => u.tokens_last_hour }],
        amount: (value, unit) => `${unit}${value}` };
    const { usageHTML } = panels(['usageHTML'], scope);
    const html = usageHTML({ day_cost_usd: 0.9, tokens_last_hour: 5000, unpriced_calls: 2, roles: { task: { calls: 1, cost: 0.2 }, brain: { calls: 3, cost: 0.7 } } }, { usd_per_day: 1, tokens_per_hour: null });
    assert.match(text(html), /^Today \$0\.9 of \$1 Tokens 5000 brain: 3 requests, \$0\.7 · task: 1 request, \$0\.2 2 requests came with no price/);
    assert.match(html, /bar near"><i style="width:90%"/);
    assert.match(usageHTML({ day_cost_usd: 3 }, { usd_per_day: 0, tokens_per_hour: null }), /bar full"><i style="width:100%"/);
});
