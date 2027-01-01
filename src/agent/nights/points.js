// SPDX-License-Identifier: CC0-1.0
// What nights offers the other modules (docs/framework.md).
import { defineSlot } from '../framework/index.js';

/** Whether the bot is shut in a shelter it made or found for the night: `() => boolean`. With no answer it never is. */
export const SHUT_IN = defineSlot({ name: 'shut_in', about: 'Whether the bot is shut in a shelter for the night', fallback: () => false });

/** Whether the bot has a bed for the night, in its bag or one of its own near enough to go to: `() => boolean`. No answer without the nights module. */
export const HAS_BED = defineSlot({ name: 'has_bed', about: 'Whether the bot has a bed for the night' });

/**
 * Whether whoever the bot is at work for has gone to bed or dug in for the night themselves: `(by: string|null) => boolean`, `by` as
 * the asker has it (turn/asker.js), null where nobody can tell. Their work can wait till the morning then, and the bot sees to its
 * own night. With no answer it never is.
 */
export const ASKER_RESTS = defineSlot({ name: 'asker_rests', about: 'Whether whoever the bot is at work for has gone to rest for the night', fallback: () => false });

/**
 * Shuts the shelter the bot has just opened, while it still stands in it: `async () => boolean`, whether it is shut in now.
 * The quickest way there is to get away from what waits outside, for a reflex that would run from it. Nights provides it.
 */
export const SHUT_AGAIN = defineSlot({ name: 'shut_again', about: 'Shuts the shelter the bot has just opened, while it stands in it', fallback: () => Promise.resolve(false) });

/**
 * Getting the bot somewhere safe for a while in which no model decides anything (a usage limit that is reached):
 * `{ needed, safe, go, over }`. `needed()`: whether anything can hurt it where it plays. `safe()`: whether it lies in a bed, or
 * is shut in. `go()`: goes home if that is near, and to bed or into a shelter, and stays there, by day too. `over()`: it may
 * come out again. No answer without the nights module.
 */
export const SAFE_PLACE = defineSlot({ name: 'safe_place', about: 'Gets the bot somewhere safe while no model can decide for it' });
