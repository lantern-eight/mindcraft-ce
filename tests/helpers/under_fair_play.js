// SPDX-License-Identifier: CC0-1.0
// A stand-in bot that knows of a fixture world only what fair play lets it: its world queries are answered from what it has seen.
import { NO_BUDGETS } from './fixture_world.js';
import { answer } from './slots.js';
import { WORLD_QUERIES } from '../../src/agent/library/world_queries.js';
import { fairQueries, registerFairPlay, unregisterFairPlay } from '../../src/agent/fairplay/fair_queries.js';
import { resolvePolicy } from '../../src/agent/fairplay/policy.js';
import { createPerception } from '../../src/agent/perception/perception.js';

/** Puts the bot under fair play until the test is over. `world` is a fixture world (fixture_world.js). */
export function underFairPlay(t, bot, world) {
    const policy = resolvePolicy({ fair_play: 'strict' });
    const perception = createPerception({ bot, rules: policy, getStateId: (x, y, z) => world.getStateId(x, y, z), ...NO_BUDGETS });
    registerFairPlay(bot, { perception, policy });
    answer(bot, WORLD_QUERIES, fairQueries);
    t.after(() => { answer(bot, WORLD_QUERIES, null); unregisterFairPlay(bot); });
}
