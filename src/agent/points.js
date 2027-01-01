// SPDX-License-Identifier: CC0-1.0
// What the agent keeps for itself, as its own code and the modules ask for it (docs/framework.md).
import { ask, defineSlot } from './framework/index.js';

/**
 * Where the places saved by name are kept (`!rememberHere`, the bot's last death). An answer has the calls of the
 * agent's own bank (memory_bank.js): `rememberPlace(name, x, y, z)`, `recallPlace(name)` (`[x, y, z]`, or
 * undefined for no position), `getJson()` and `loadJson(json)` for the save files, and `getKeys()`, the names in
 * one line. World memory answers, and keeps every name in the agent's own bank as well. With no answer the
 * places are in that bank alone: ask through `savedPlacesOf`, which falls back to it.
 */
export const SAVED_PLACES = defineSlot({ name: 'saved_places', about: 'Keeps the places saved by name' });

/** The names a home is saved by, the first one first. */
export const HOMES = ['home', 'base'];

/** Where an agent's saved places are kept. Ask when they are needed: the module that answers may come and go. */
export const savedPlacesOf = agent => ask(agent, SAVED_PLACES) ?? agent.memory_bank;
