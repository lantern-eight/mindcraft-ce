// SPDX-License-Identifier: CC0-1.0
// The commands the model has, as a registry modules add to (docs/framework.md).
//
// The list itself is Mindcraft-CE's (index.js), one for the process, as there is one agent in a process. What
// is added here is that a module's commands are its own: they leave the list with the module, and a name is
// never taken from another by accident.
import { defineRegistry } from '../framework/index.js';
import { commandNamed, registerCommand, unregisterCommand } from './index.js';

/** Command name -> the module whose command holds it, and that command. */
const owners = new Map();

/**
 * The commands: `ctx.register(COMMANDS, command, { action, replace })`. A command is shaped like Mindcraft-CE's
 * own (`name` starting with "!", `description`, `params`, `perform(agent, ...args)`).
 * - `action: true` says the command makes the bot do something, as opposed to answering a question.
 * - `replace: true` takes the name over from the command that has it (world memory's `!recall` in place of
 *   fair play's). One command may take a name over; a second that tries is an error. Without it, a name that
 *   is taken is an error too: the module's command would go missing.
 * There is one list for the process. A module set up for a second agent of the process (in a test) finds its
 * names held by its own commands for the first, which keep them: a command is handed the agent it acts for.
 */
export const COMMANDS = defineRegistry({
    name: 'commands', about: 'The commands the model has',
    put({ by }, command, { action = false, replace = false } = {}) {
        const holder = commandNamed(command?.name);
        const mine = owners.get(command?.name);
        if (holder && mine?.by === by && mine.command === holder) return () => {};
        if (holder && holder !== command && !replace)
            throw new Error(`the command ${command.name} is another's already (to take its place, register with replace: true)`);
        registerCommand(command, { action, replace });
        owners.set(command.name, { by, command });
        return () => {
            if (owners.get(command.name)?.command === command) owners.delete(command.name);
            unregisterCommand(command);
        };
    },
});
