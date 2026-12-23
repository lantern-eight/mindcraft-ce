// SPDX-License-Identifier: CC0-1.0
// The commands the model has, as a registry modules add to (docs/framework.md).
//
// Mindcraft-CE's commands are one list, the same for every agent (index.js). What a module adds is its agent's
// own: it is there for that agent alone, leaves with the module, and never takes a name from another by
// accident.
import { defineRegistry } from '../framework/index.js';
import { addCommand } from './index.js';

/**
 * The commands: `ctx.register(COMMANDS, command, { action, replace, withhold })`. A command is shaped like Mindcraft-CE's
 * own (`name` starting with "!", `description`, `params`, `perform(agent, ...args)`).
 * - `action: true` says the command makes the bot do something, as opposed to answering a question.
 * - `replace: true` takes the name over from the command that has it, for a module whose command is meant to do
 *   what another's does in its place. One command may take a name over; a second that tries is an error.
 *   Without it, a name that is taken is an error too: the module's command would go missing.
 * - `withhold: true` takes the command of that name away from the agent, for as long as the module is on: only
 *   the entry's `name` is read. For a command that, under the module's rules, could only be refused. Any number
 *   of modules may withhold one name, and while one does, a command added over it doesn't bring it back.
 * Read them with `getCommand(name, agent)` and `getCommands(agent)` (index.js): asked with no agent, those
 * answer Mindcraft-CE's commands alone.
 */
export const COMMANDS = defineRegistry({
    name: 'commands', about: 'The commands the model has',
    put: ({ kernel }, command, options = {}) => addCommand(kernel, command, options),
});
