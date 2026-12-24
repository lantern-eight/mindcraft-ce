// SPDX-License-Identifier: CC0-1.0
// Fair play as a start sets it up, for a test or a live scene: with world memory, when its setting is on, since
// the two share one perception, and routing, which walks the bot over what it has seen (docs/framework.md, "By
// Hand"). `installFairPlay` is fair play alone. Import this after the settings are set: the modules read them.
import { runTogether } from '../../src/agent/framework/index.js';
import fairPlay from '../../src/agent/fairplay/index.js';
import worldMemory from '../../src/agent/memory/index.js';
import routing from '../../src/agent/corridor/index.js';

/**
 * Sets fair play, world memory and routing up together on an agent, in the modules' order.
 * @param {object} agent - the CE Agent, after initModes
 * @param {object} [options] - the modules' options (`memoryDir`, `perceptionOptions`, ...), and `config`
 * @returns {object|null} the fair-play handle, or null when fair play is off
 */
export function fairPlayAsAtStart(agent, options) {
    return runTogether([worldMemory, fairPlay, routing], agent, options)[1];
}
