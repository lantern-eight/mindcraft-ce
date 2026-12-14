// SPDX-License-Identifier: CC0-1.0
// The tick loop: what the bot does unasked (docs/framework.md). Its modes, as a registry modules add to.
//
// The list and its controller are Mindcraft-CE's (src/agent/modes.js): an ordered list, tried from the top at
// every tick, where an earlier mode that is acting keeps the later ones from their turn. A mode's place in the
// list is its priority. The list is one for the process, as there is one agent in a process; what is added
// here is that a module's modes are its own: they leave the list with the module, and a name is never taken
// from another by accident.
import { defineRegistry } from '../framework/index.js';
import { modeNamed, registerMode, unregisterMode } from '../modes.js';

/** Mode name -> the module whose mode has it, and that mode. */
const owners = new Map();

/**
 * The modes: `ctx.register(MODES, mode, { before, after, replace })`. A mode is shaped like Mindcraft-CE's own
 * (`name`, `description`, `interrupts`, `on`, `update(agent)`).
 * - `before` or `after` names the mode it goes next to. With neither, it goes last.
 * - `replace: true` takes the name over from the mode that has it, and its place when none is given (fair
 *   play's idle look for `idle_staring`). Without it, a name that is taken is an error. The mode replaced is
 *   back when the module is taken off the agent.
 * A module that is set up again (another agent of the process, in a test) takes its own names back without a
 * word. A profile that names the mode decides whether it is on.
 */
export const MODES = defineRegistry({
    name: 'modes', about: 'What the bot does unasked, in the order it is tried',
    put({ by }, mode, { before = null, after = null, replace = false } = {}) {
        if (!mode?.name || typeof mode.update !== 'function') throw new Error('a mode needs a name and an update function');
        const mine = owners.get(mode.name);
        if (mine?.by === by) unregisterMode(mine.mode);
        const holder = modeNamed(mode.name);
        if (holder && holder !== mode && !replace)
            throw new Error(`the mode ${mode.name} is another's already (to take its place, register with replace: true)`);
        registerMode(mode, { before, after });
        owners.set(mode.name, { by, mode });
        return () => {
            if (owners.get(mode.name)?.mode === mode) owners.delete(mode.name);
            unregisterMode(mode);
        };
    },
});
