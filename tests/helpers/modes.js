// SPDX-License-Identifier: CC0-1.0
// Gives a test's agent its own modes, as an agent's start does (initModes), so a module can add its modes to them.
import { initModes } from '../../src/agent/modes.js';

/**
 * Makes the agent's modes: a copy of the stock ones on `agent.bot.modes`, turned on and off as `profileModes` says.
 * @param {object} agent - with a `bot`
 * @param {object|null} [profileModes] - mode name -> on, as a profile's `modes`
 * @returns {object} the agent
 */
export function withModes(agent, profileModes = null) {
    agent.prompter ??= {};
    agent.prompter.getInitModes ??= () => profileModes;
    initModes(agent);
    return agent;
}
