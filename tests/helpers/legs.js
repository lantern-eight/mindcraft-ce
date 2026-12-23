// SPDX-License-Identifier: CC0-1.0
// Puts fair legs on a bot by hand, for a test or a live scene of the legs without the routing module
// (src/agent/corridor/install.js), which gives an agent's bot its own.
import { installFairLegs, walkOnLegs } from '../../src/agent/legs/fair_legs.js';
import { attach } from './attach.js';

/**
 * @param {object} agentOrBot - an agent (it has a `bot`), or a bot by itself
 * @param {object} options - as for `installFairLegs`
 * @returns {object} the legs, which the bot walks on until their `stop()`
 */
export function putOnLegs(agentOrBot, options) {
    return attach(agentOrBot, ctx => {
        const legs = installFairLegs(ctx.bot, options);
        walkOnLegs(ctx, () => (legs.stopped ? null : legs));
        ctx.own(() => legs.stop());
        return legs;
    });
}
