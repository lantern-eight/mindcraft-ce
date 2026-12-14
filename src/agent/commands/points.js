// SPDX-License-Identifier: CC0-1.0
// The commands the model has, as a registry modules add to (docs/framework.md).
//
// The list itself is Mindcraft-CE's (index.js), one for the process, as there is one agent in a process. What
// is added here is that a module's commands are its own: they leave the list with the module, and a name is
// never taken from another by accident.
import { defineRegistry } from '../framework/index.js';
import { commandNamed, registerCommand, unregisterCommand } from './index.js';

/** Command name -> the modules with a command of that name here, and those commands: the holder, and one it replaced. */
const owners = new Map();

/**
 * The commands: `ctx.register(COMMANDS, command, { action, replace })`. A command is shaped like Mindcraft-CE's
 * own (`name` starting with "!", `description`, `params`, `perform(agent, ...args)`).
 * - `action: true` says the command makes the bot do something, as opposed to answering a question.
 * - `replace: true` takes the name over from the command that has it, for a module whose command is meant to do
 *   what another's does in its place. One command may take a name over; a second that tries is an error.
 *   Without it, a name that is taken is an error too: the module's command would go missing.
 * There is one list for the process. A module set up for a second agent of the process (in a test) finds its
 * names held by its own commands for the first, which keep them: a command is handed the agent it acts for.
 */
export const COMMANDS = defineRegistry({
    name: 'commands', about: 'The commands the model has',
    put({ by }, command, { action = false, replace = false } = {}) {
        const holder = commandNamed(command?.name);
        const held = owners.get(command?.name) ?? [];
        // The module has a command of this name already, the holder or one another module replaced: that one stays.
        if (holder && held.some(own => own.by === by)) return () => {};
        if (holder && holder !== command && !replace)
            throw new Error(`the command ${command.name} is another's already (to take its place, register with replace: true)`);
        // A command that is in the list as it is was put there by other code, whose it stays.
        if (!registerCommand(command, { action, replace })) return () => {};
        const own = { by, command };
        owners.set(command.name, [...held, own]);
        return () => {
            owners.set(command.name, (owners.get(command.name) ?? []).filter(other => other !== own));
            unregisterCommand(command);
        };
    },
});
