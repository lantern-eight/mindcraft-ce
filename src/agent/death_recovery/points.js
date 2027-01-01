// SPDX-License-Identifier: CC0-1.0
// What death recovery offers the other modules (docs/framework.md).
import { defineSlot } from '../framework/index.js';

/**
 * The bed the bot comes back at when it dies, as far as it knows: `() => {x, y, z}|null`, in the dimension the bot is
 * in. It is the last bed it slept in, or set its respawn point with, until a death shows that it no longer holds. With
 * no answer nobody keeps it.
 */
export const RESPAWN_BED = defineSlot({ name: 'respawn_bed', about: 'The bed the bot comes back at when it dies', fallback: () => null });

/**
 * The bot's last deaths, the newest last: `() => {at, spot: {x, y, z}, dimension, mob}[]`, `at` in milliseconds and `mob` the
 * name in words of the mob that had a hand in it ("zombie"), or null. Only those since the process started. With no answer
 * nobody keeps them.
 */
export const RECENT_DEATHS = defineSlot({ name: 'recent_deaths', about: 'Where the bot died lately, and what killed it', fallback: () => [] });

/**
 * What a death took and the bot was told to go back for, until it is there or the things are gone: `() => {spot,
 * going}|null`. `going` is whether the bot is on its way to them. Nights asks it, to keep the word about a missing bed
 * until that is over. With no answer there is nothing to go back for.
 */
export const LOST_THINGS = defineSlot({ name: 'lost_things', about: 'What the bot is on its way back to after a death', fallback: () => null });
