// SPDX-License-Identifier: CC0-1.0
// The usage limits, seen and changed from the MindServer page while the bot runs. The usage meter
// (src/models/usage.js) reads its limits at every request, so a new one holds from the next request on, and a bot that
// stopped at a limit goes on once it is raised. The MindServer keeps what was set, for the bot's next start.
import { serverProxy } from '../mindserver_proxy.js';
import { PAGE_REQUESTS } from './points.js';

/** What can be limited, as in `usage_budget`. */
export const LIMITS = ['usd_per_session', 'usd_per_day', 'tokens_per_hour'];

/** The limits in what a page sent: each a number from 0 up, or null for none. Throws, in words, on anything else. */
export function readLimits(asked) {
    const limits = {};
    for (const key of LIMITS) {
        if (!Object.hasOwn(asked ?? {}, key)) continue;
        const value = asked[key];
        if (value !== null && !(typeof value === 'number' && Number.isFinite(value) && value >= 0)) throw new Error(`${key} is a number from 0 up, or empty for no limit.`);
        limits[key] = value;
    }
    return limits;
}

/**
 * @param {object} ctx - the module's context. Its options: `keep(key, value)`, which has the MindServer keep a setting
 */
export function limitsFromPage(ctx) {
    const keep = ctx.options.keep ?? ((key, value) => serverProxy.keepSetting(key, value));
    const inForce = agent => Object.fromEntries(LIMITS.map(key => [key, agent.prompter?.usage?.config?.[key] ?? null]));
    ctx.register(PAGE_REQUESTS, {
        name: 'usage_limits',
        state: inForce,
        answer(agent, asked) {
            const usage = agent.prompter?.usage;
            if (!usage) throw new Error('This bot counts no usage.');
            usage.config = { ...usage.config, ...readLimits(asked) };
            keep('usage_budget', usage.config);
            return inForce(agent);
        },
    });
}
