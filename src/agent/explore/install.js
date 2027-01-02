// SPDX-License-Identifier: CC0-1.0
// Exploring as a module of the agent: when it is on, and what it sets up.
//
// Exploring is its own feature behind its own setting (`explore`). It needs nothing else from this fork: with
// fair play off it walks and looks the way stock Mindcraft does. With fair play on, everything it sees comes
// through perception and every leg is planned by fair legs, because it asks world.js and the pathfinder like
// any other skill. With world memory on as well, it heads for land the bot hasn't looked over yet, and knows
// what the bot remembers seeing farther off. With death recovery on, it tells of the bot's recent deaths on its way.
import { ask, defineModule, runAlone } from '../framework/index.js';
import { WORLD_MEMORY } from '../memory/points.js';
import { COMMANDS } from '../commands/points.js';
import { RECENT_DEATHS } from '../death_recovery/points.js';
import { createExploring } from './commands.js';

/** Exploring, as a module of the agent (docs/framework.md). */
export const explore = defineModule({
    name: 'explore',
    about: 'Walks out to find what the bot has not seen',
    enabled: config => config.explore === true,
    settings: ['explore'],
    setup,
});

/**
 * Sets exploring up on an agent by hand: a test, a live scene, a host of its own.
 * @param {object} agent
 * @param {object} [options] - the module's options (see `setup`), and `config`, the settings to go by
 * @returns {object|null} what `setup` returns, or null when the settings leave it off
 */
export const installExplore = (agent, options) => runAlone(explore, agent, options);

/** World memory, while a world is open: exploring asks it what the bot has seen of the land. */
const openMemoryOf = agent => { const memory = ask(agent, WORLD_MEMORY); return memory?.isOpen ? memory : null; };

/**
 * @param {object} ctx - the module's context. Its options: `deps`, stand-ins for the legs, for tests
 * @returns {{commands: string[]}} what was added
 */
function setup(ctx) {
    const { commands, died } = createExploring({ memoryOf: openMemoryOf, deathsOf: agent => ask(agent, RECENT_DEATHS)(), ...ctx.options.deps });
    if (ctx.bot) ctx.listen(ctx.bot, 'death', () => died(ctx.agent));
    for (const command of commands) ctx.register(COMMANDS, command, { action: true });
    return { commands: commands.map(c => c.name) };
}
