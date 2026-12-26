// SPDX-License-Identifier: CC0-1.0
// A tool for whoever decides what the bot does and says: one of the Brain's in Brain mode, where the Task has no use for
// it, and a command otherwise.
import { BRAIN_TOOLS } from './points.js';
import { COMMANDS } from '../commands/points.js';

/**
 * Offers a module's tool to whoever decides. For a module's `setup`.
 * @param {object} ctx - the module's context
 * @param {{name: string, description: string, properties: object, required: string[], perform: Function}} tool - as for
 *   `BRAIN_TOOLS` (points.js). Each property is of a type commands have too: `string`, or `boolean`
 */
export function offerToDecider(ctx, tool) {
    if (ctx.agent.prompter?.use_brain) { ctx.register(BRAIN_TOOLS, tool); return; }
    const keys = Object.keys(tool.properties);
    ctx.register(COMMANDS, {
        name: `!${tool.name}`,
        description: tool.description,
        params: Object.fromEntries(keys.map(key => [key, { ...tool.properties[key], optional: !tool.required.includes(key) }])),
        perform: (agent, ...values) => tool.perform(agent, Object.fromEntries(keys.map((key, i) => [key, values[i]])), { source: null }),
    });
}
