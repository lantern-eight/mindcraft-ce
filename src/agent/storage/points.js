// SPDX-License-Identifier: CC0-1.0
// What chest storage offers the other modules: slots it answers when putting away and fetching are on
// (`store_and_fetch`). With chest storage off, or those off, each has no answer, and the asker does without.
import { defineSlot } from '../framework/index.js';

/**
 * Puts items away in the chests meant for them, by the chest rules: `async (items, request) => result`.
 *
 * `items` are `{name, count}` each. `request` has `whose` ("any" for the bot's own and shared chests, or a
 * player's name), `distance`, and `asked`, whether a player is behind it. The result has `status` ('ok',
 * 'partial', 'failed', or 'none' when no chest near is meant for them), `text` for the model, and `stored`, how
 * many items went into chests. Farming asks it at the end of a round, to take the harvest to the field's chest.
 */
export const STORER = defineSlot({ name: 'storer', about: 'Puts items away in the chests meant for them, by the chest rules' });

/**
 * Fetches an item from the chests and shelves the bot may take from: `async (name, count) => result`.
 *
 * The result has `status` ('ok', 'partial' or 'failed'), `text` for the model, and `taken`, a list of
 * `{label, owner, count}` saying where it took from. Smelting asks it for an empty bucket for a lava farm.
 */
export const FETCHER = defineSlot({ name: 'fetcher', about: 'Fetches an item from the chests the bot may take from' });

/**
 * The chests that are free for the bot to use, for a module that stores things on the bot's own idea (the stash module): its
 * own, the shared ones, and those its mates share (mates.js):
 * - `list()`: every one of them in this dimension, wherever it is: `{x, y, z, name, own, by, items, free, at}`. `own`: it is
 *   the bot's own; `by`: the mate whose it is, or null. `items` and `free` are what was in it when the bot last looked, and
 *   `at` when that was, or null when it can't tell.
 * - `put(items, distance)`: puts `{name, count}` items in the chests around the bot. As STORER, but in any chest that takes
 *   them, not only one meant for them.
 * - `putAll(keep, distance)`: everything the bot need not carry, as `!putAway("all")` does. `keep` is what stays besides, as
 *   counts by name (-1 for all).
 * - `take(name, count, distance)`: takes an item out of the chests around the bot. As FETCHER.
 * - `claim(pos)`: writes the chest at a spot down as the bot's own, whoever it was placing it for.
 */
export const OWN_CHESTS = defineSlot({ name: 'own_chests', about: 'The chests the bot may use unasked, and putting things in them' });
