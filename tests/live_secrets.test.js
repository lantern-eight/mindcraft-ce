// SPDX-License-Identifier: CC0-1.0
// What a module shows holds no key of the agent's, those included that come with a change of its settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { defineModule, runAlone } from '../src/agent/framework/index.js';
import { scrubberFor } from '../src/agent/live_secrets.js';
import { Facts } from '../src/utils/facts.js';

test('a key that comes with a change of settings is hidden from then on, and the one it replaced stays hidden', () => {
    const agent = { name: 'Andy', bot: {}, liveSettings: { events: new Facts() } };
    const config = { decisions: { api_key: 'the-first-key' } };
    let scrub;
    runAlone(defineModule({ name: 'shows', setup(ctx) { scrub = scrubberFor(ctx); } }), agent, { config });
    assert.equal(scrub('the-first-key, the-second-key'), '[secret], the-second-key');
    config.decisions = { api_key: 'the-second-key' };
    agent.liveSettings.events.tell('changed', { changed: ['decisions'] });
    assert.equal(scrub('the-first-key, the-second-key'), '[secret], [secret]');
});
