// SPDX-License-Identifier: CC0-1.0
// Exploring as a module of the agent: when it is on, and what it sets up.
//
// Exploring is its own feature behind its own setting (`explore`). It needs nothing else from this fork: with
// fair play off it walks and looks the way stock Mindcraft does. With fair play on, everything it sees comes
// through perception and every leg is planned by fair legs, because it asks world.js and the pathfinder like
// any other skill. With world memory on as well, it heads for land the bot hasn't looked over yet, and knows
// what the bot remembers seeing farther off. It also gives the NPC's item goals a way of exploring for what
// they need (the EXPLORE_WAY slot, library/points.js).
import { ask, defineModule, runAlone } from '../framework/index.js';
import { WORLD_MEMORY } from '../memory/points.js';
import { COMMANDS } from '../commands/points.js';
import { EXPLORE_WAY } from '../library/points.js';
import { createExploring } from './commands.js';

const NPC_STRETCH = 64;  // blocks per call when the NPC's item goal explores for something

/** Exploring, as a module of the agent (docs/framework.md). */
export const explore = defineModule({
    name: 'explore',
    about: 'Walks out to find what the bot has not seen',
    enabled: config => config.explore === true,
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
    const { agent } = ctx;
    const { commands, run } = createExploring({ memoryOf: openMemoryOf, ...ctx.options.deps });
    for (const command of commands) ctx.register(COMMANDS, command, { action: true });
    // The NPC's item goals explore for what they need, a stretch at a time on a kept heading, instead of
    // stepping a few blocks any way at all. Each call is 64 blocks: the goal checks again after each.
    ctx.provide(EXPLORE_WAY, what => run(agent, what, 'on', NPC_STRETCH));
    return { commands: commands.map(c => c.name) };
}
