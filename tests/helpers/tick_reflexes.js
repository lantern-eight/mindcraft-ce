// SPDX-License-Identifier: CC0-1.0
// Mindcraft-CE's tick reflexes set up on a bot by itself, for a test that has a bot and no agent: the module is
// set up on an agent of that bot alone, the same agent each time, so a second set-up is the error it is for an
// agent (src/agent/tick_reflexes/index.js).
import { installTickReflexes } from '../../src/agent/tick_reflexes/index.js';

const agents = new WeakMap(); // bot -> the agent made for it

/**
 * @param {object} bot - with the tick loop started (startTickPhase)
 * @returns {object} the agent the reflexes were set up on
 */
export function installReflexes(bot) {
    let agent = agents.get(bot);
    if (!agent) agents.set(bot, agent = { bot });
    installTickReflexes(agent);
    return agent;
}
