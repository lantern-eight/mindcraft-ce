// SPDX-License-Identifier: CC0-1.0
// The action layer: every action the bot takes, whoever starts it, as a pipeline, and what is asked about the
// code the model writes, as a slot (docs/framework.md).
//
// A command of the model's, a mode, a reflex and an action resumed all start through the agent's action runner
// (src/agent/action_runtime.js), which runs this pipeline round its own work. So what stands here stands in the
// way of all of them, and no module replaces the runner's method.
import { definePipeline, defineSlot } from '../framework/index.js';
import { toolResult } from '../tool_result.js';

/** The result of an action that was not started because a module refused it, in the shape the runner's own results have. */
function blocked(refusal) {
    const result = toolResult('blocked', refusal.message, refusal.code ?? 'refused');
    return { ...result, success: false, message: result.text, interrupted: false, timedout: false };
}

/**
 * `agent.actions.runAction(label, fn, options)`. It answers with the action's result (src/agent/tool_result.js,
 * with `success`, `message`, `interrupted` and `timedout`), and never throws for what the action did.
 * - `guard`: whether the bot may act at all. An action refused is not started: it answers a `blocked` result
 *   with the refusal's words, and its `code` when it has one.
 *
 * Nothing is added to a result here for the model to read: not every action's result is read (a mode's is
 * thrown away). That is done where a result is read (`RESULT`, src/agent/turn/points.js).
 *
 * Below every band is the runner: its wait for a reflex's hold (src/agent/action_hold.js), its queue, and the
 * action.
 */
export const ACTION = definePipeline({
    name: 'action', about: 'Runs one of the bot\'s actions to its end', bands: ['guard'], refused: blocked,
});

/**
 * What runs the code the model writes (`!newAction`, `executeCode`, augments): `() => runner | null`.
 * - A runner has Mindcraft-CE's contract (`makeSandboxRunner`, src/agent/coder.js): `compile(src)` takes a function
 *   expression, `(async (bot, ...inputs) => { ... })`, puts its stop checks in, and returns `{ main, unwrap? }`;
 *   `main(...inputs)` runs it with the bot the runner hands out and plain values; `unwrap(thrown)` turns what the
 *   code threw back into the value it threw. Its `gives` lists what the code has in scope, a few words each, for
 *   the coding prompts (`$CODE_ENV`). Fair play's (src/agent/fairplay/code_runner.js) hands the code a facade of the
 *   bot that knows only what the bot has seen, and no `require`.
 * - `null` leaves the code to Mindcraft-CE's sandbox (src/agent/library/sandbox.js), one per agent.
 * - It throws, with words for the model, when code writing is turned off. That is asked before a model call.
 * With no answer the code runs in the sandbox. The asker is `codeRunnerFor(agent)` in src/agent/coder.js, at
 * every use, so an answer that changes while the agent runs is followed.
 */
export const CODE_RUNNER = defineSlot({ name: 'code_runner', about: 'What runs the code the model writes', fallback: () => null });
