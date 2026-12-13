// SPDX-License-Identifier: CC0-1.0
// World memory's public face: what code outside src/agent/memory/ may use of it.
//
// Code elsewhere imports from this file, or from the two files that only know about blocks (`kinds.js`, what a
// chest, a door or a crop is, and `block_state.js`, block states as named properties), which run nothing and can
// be imported from anywhere, even from code that memory itself loads. Every other file in the folder is memory's
// own, and may change shape without notice.
//
// At run time, the memory open for an agent is its handle, `agent.worldMemory` (see installWorldMemory): ask its
// questions (handle.js) rather than importing anything, so that a module works the same with world memory off.

import { defineModule } from '../framework/index.js';
import { installWorldMemory } from './install.js';

// World memory as a module of the agent (src/agent/modules.js). What it is handed of the modules round it comes
// as its `links` option.
export default defineModule({
    name: 'world_memory',
    about: 'The bot remembers what it has seen: chests, places, the ground it walked',
    enabled: config => config.world_memory === true,
    setup: ctx => installWorldMemory(ctx.agent, { config: ctx.config, ...ctx.options }),
});

// Turning it on for an agent by hand, and what it can be handed of the modules round it.
export { installWorldMemory, attachWorldMemory, NO_LINKS, RECORDING_RULES, placeBank, asAction } from './install.js';
// The pieces, for a host that puts them together its own way: the store, the recorder that fills it from what the
// bot sees, and the navigator that walks the trail it keeps.
export { openMemory } from './store.js';
export { createRecorder } from './recorder.js';
export { createNavigator, pathfinderLegs } from './navigator.js';
// What the map service is fed from memory, and what a walk routed over the map asks of it.
export { mapSourceFor, feedFor, MemoryColumns } from './map_feed.js';
export { routeMemory } from './route_memory.js';
// How the commands put what the bot remembers into words.
export { ago, recallText } from './commands.js';
