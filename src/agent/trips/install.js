// SPDX-License-Identifier: CC0-1.0
// Turns the trip commands on for an agent. Called once from agent.js.
//
// They are behind their own setting (`trips`) and need nothing else from this fork. With fair play on, the walks
// they make plan with fair legs like any other; with corridors on, a far trip is walked along a corridor; with
// stuck recovery on, a trip told not to dig doesn't dig by hand either.
import settings from '../settings.js';
import { registerCommand } from '../commands/index.js';
import { tripCommands } from './commands.js';

/**
 * @param {object} agent
 * @param {object} [options]
 * @param {object} [options.config] - the settings to go by
 * @param {object} [options.deps] - stand-ins for the walks, for tests
 * @returns {{commands: string[]}|null} what was added, or null when the setting is off
 */
export function installTrips(agent, { config = settings, deps = {} } = {}) {
    // Only an outright `true` turns it on, so a config that leaves the key out gets stock behavior.
    if (config.trips !== true) return null;
    const commands = tripCommands(deps);
    for (const command of commands) registerCommand(command, { action: true });
    return { commands: commands.map(c => c.name) };
}
