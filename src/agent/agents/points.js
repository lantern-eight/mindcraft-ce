// SPDX-License-Identifier: CC0-1.0
// Where a module stands round the Brain (docs/framework.md): the tools it has, whether it starts anything unasked, what wakes it
// with nothing to do, and what it is told when the bot is back from a death. What the Brain is told with every request is in src/models/points.js.
import { defineRegistry, defineSlot } from '../framework/index.js';
import { addBrainTool } from './brain.js';
import { addWaker } from './wakes.js';

/**
 * The tools the Brain has: `ctx.register(BRAIN_TOOLS, { name, description, properties, required, ends, covers, perform })`.
 * `properties` and `required` are the arguments' JSON schema, checked before
 * `perform(agent, args, { source, step, interrupted })` is called. `source` is whom the Brain is answering, `step` how
 * many replies it gave before in this turn, and `interrupted()` whether the turn was stopped meanwhile, for a tool that
 * waits before it acts. What it answers, a string, is handed back to the Brain, which goes on from it, and what it
 * throws is told to the Brain as an error. The built-in ones (directTask, say, wait and the rest) are the agent
 * system's own and can't be replaced.
 * With `ends: true` a call of it is what the Brain's turn came to, as `directTask` is: it is not asked to go on.
 * `covers(name, args)` says whether it does what a job's tool of that name does with these arguments, for a Brain that calls
 * that one instead.
 * Tools that come and go while the bot plays are one entry, `{ name, tools }`: `tools(agent)` answers them at each request.
 * Read them with `brainToolsOf(agent)` (brain.js).
 */
export const BRAIN_TOOLS = defineRegistry({
    name: 'brain_tools', about: 'The tools the Brain has',
    put: ({ kernel }, tool) => addBrainTool(kernel, tool),
});

/**
 * What to do about a death, asked once the bot is back and has stayed alive a moment: `(death) => string|null`, or a
 * promise of it. `death` is `{ notes, times, cut }`: what the server said of each death, how many there were in a row,
 * and the work they cut short (deaths.js). The words are told to whoever decides what comes next.
 */
export const AFTER_DEATH = defineSlot({ name: 'after_death', about: 'What to do about a death, once the bot is back' });

/**
 * What wakes the Brain of a bot with no job and no goal, but for someone who speaks to it: `ctx.register(WAKES, { name, when })`.
 * `when()` answers it in words that go on from "nothing will wake you until", such as "another night is over", or null while
 * it won't. Whoever wakes such a bot says so here, since its Brain is told that nothing else comes.
 */
export const WAKES = defineRegistry({
    name: 'wakes', about: 'What wakes the Brain of a bot with nothing to do',
    put: ({ kernel }, waker) => addWaker(kernel, waker),
});

/** Whether the bot only does what it is asked to, `() => boolean`: then it is not told that nobody will wake it. */
export const ONLY_ASKED = defineSlot({ name: 'only_asked', about: 'Whether the bot starts nothing by itself' });
