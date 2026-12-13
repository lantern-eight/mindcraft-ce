// SPDX-License-Identifier: CC0-1.0
// The action layer: every action the bot takes, whoever starts it, as a pipeline (docs/framework.md).
//
// A command of the model's, a mode, a reflex and an action resumed all start through the agent's action runner
// (src/agent/action_runtime.js), which runs this pipeline round its own work. So what stands here stands in the
// way of all of them, and no module replaces the runner's method.
import { definePipeline } from '../framework/index.js';
import { toolResult } from '../tool_result.js';

/** The result of an action that was not started because a module refused it, in the shape the runner's own results have. */
function blocked(refusal) {
    const result = toolResult('blocked', refusal.message, refusal.code ?? 'refused');
    return { ...result, success: false, message: result.text, interrupted: false, timedout: false };
}

/**
 * `agent.actions.runAction(label, fn, options)`. It answers with the action's result (src/agent/tool_result.js,
 * with `success`, `message`, `interrupted` and `timedout`), and never throws for what the action did.
 * - `news`: what has happened meanwhile that the model should hear of, added to the next result.
 * - `guard`: whether the bot may act at all. An action refused is not started: it answers a `blocked` result
 *   with the refusal's words, and its `code` when it has one.
 * - `notes`: what the bot noticed along the way, added to its result.
 * - `hint`: what the result means, in a sentence, where its own words would mislead (a search that found
 *   nothing, under fair play). Innermost, so it comes right after the action's own words.
 *
 * Below every band is the runner: its wait for a reflex's hold (src/agent/action_hold.js), its queue, and the
 * action.
 */
export const ACTION = definePipeline({
    name: 'action', about: 'Runs one of the bot\'s actions to its end', bands: ['news', 'guard', 'notes', 'hint'], refused: blocked,
});
