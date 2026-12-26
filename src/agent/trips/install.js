// SPDX-License-Identifier: CC0-1.0
// The trip commands as a module of the agent: when they are on, and what is set up.
//
// They are behind their own setting (`trips`) and need nothing else from this fork. With fair play on, the walks
// they make plan with fair legs like any other; with corridors on, a far trip is walked along a corridor; with
// stuck recovery on, a trip told not to dig doesn't dig by hand either.
import { defineModule, runAlone } from '../framework/index.js';
import { COMMANDS } from '../commands/points.js';
import { tripCommands } from './commands.js';

/** Trips, as a module of the agent (docs/framework.md). */
export const trips = defineModule({
    name: 'trips',
    about: 'Commands that say how a trip may get there: on foot, digging, building',
    // Only an outright `true` turns it on, so a config that leaves the key out gets stock behavior.
    enabled: config => config.trips === true,
    settings: ['trips'],
    setup,
});

/**
 * Sets the trip commands up on an agent by hand: a test, a live scene, a host of its own.
 * @param {object} agent
 * @param {object} [options] - the module's options (see `setup`), and `config`, the settings to go by
 * @returns {{commands: string[]}|null} what `setup` returns, or null when the settings leave it off
 */
export const installTrips = (agent, options) => runAlone(trips, agent, options);

/**
 * @param {object} ctx - the module's context. Its options: `deps`, stand-ins for the walks, for tests
 * @returns {{commands: string[]}} what was added
 */
function setup(ctx) {
    const commands = tripCommands(ctx.options.deps ?? {});
    for (const command of commands) ctx.register(COMMANDS, command, { action: true });
    return { commands: commands.map(command => command.name) };
}
