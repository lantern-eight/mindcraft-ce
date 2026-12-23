// SPDX-License-Identifier: CC0-1.0
// What good-neighbor rules offer the other modules (docs/framework.md). With the rule for builds off, the slot
// has no answer, and the asker does without.
import { defineSlot } from '../framework/index.js';

/**
 * The rule for whose blocks the bot may break (protect.js), while `protect_builds` is on:
 * - `refusal(block)`: why the bot may not break this block, or null when it may.
 * - `words(block)`: the same as the sentence a refused dig throws, with who can let the bot break it, or null.
 * - `permit(fn)`: adds a say in it. `fn({x, y, z, name})` answers a note when the block may be broken after
 *   all (a crop in a field the bot tends), or nothing; it returns what takes the say away again.
 * Farming asks it, to let the bot harvest the fields it tends and to keep it from tilling someone's ground; and
 * collecting, to say why it left a block alone (library/left_alone.js).
 */
export const PROTECTOR = defineSlot({ name: 'protector', about: 'Says whose blocks the bot may break, and takes a say from another module' });
