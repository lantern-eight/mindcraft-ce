// SPDX-License-Identifier: CC0-1.0
// A stand-in for the agent's action runner, for a test of what modules add round an action (docs/framework.md).
import { run } from '../../src/agent/framework/index.js';
import { ACTION } from '../../src/agent/action/points.js';

/**
 * An action runner that runs every action through the action pipeline, as the agent's own does
 * (src/agent/action_runtime.js), round `start` in place of the runner's own work.
 * @param {() => object} agentNow - the agent the runner is for, asked at each action: it may not exist yet
 *   when its runner is made
 * @param {(label: string, fn: function, options?: object) => any} start - what the runner itself does
 * @returns {{runAction: (label: string, fn: function, options?: object) => Promise<any>}}
 */
export function actionsOver(agentNow, start) {
    return { runAction: (label, fn, options) => run(agentNow(), ACTION, start, label, fn, options) };
}
