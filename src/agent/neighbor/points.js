// SPDX-License-Identifier: CC0-1.0
// What good-neighbor rules offer the other modules (docs/framework.md). With the rule for builds off, the slot
// has no answer, and the asker does without.
import { defineSlot } from '../framework/index.js';

/**
 * The rule for whose blocks the bot may break (protect.js), while `protect_builds` is on:
 * - `refusal(block)`: why the bot may not break this block, or null when it may.
 * - `words(block)`: the same as the sentence a refused dig throws, with who can let the bot break it, or null.
 * - `whose({x, y, z})`: `{ own, owner }`, the bot's own hand in a block: `own` is `'temporary'` for one it placed to
 *   take down again, `'kept'` for one it built to stay, or null for one that isn't its own, and `owner` the player it
 *   built it for, or null when it built it on its own idea.
 * - `temporary({x, y, z})`: says that the next block the bot places in this cell, within a few seconds, is one it will
 *   take down again (a lid for the night, a bed for one sleep), so that it may.
 * - `permit(fn)`: adds a say in it. `fn({x, y, z, name, own, owner})` answers `{ ok: true }` when the block may be
 *   broken after all (a crop in a field the bot tends), `{ hint }` to put advice in the refusal, or nothing. `own` and
 *   `owner` are as `whose` has them. Nothing in a protected area is asked about. It returns what takes the say away
 *   again.
 * - `breaksOut()`: whether a bot held in on every side may break its way out through anyone's blocks (`break_out`). When it
 *   may not, only its own and those it knows for another bot's.
 * Farming asks it, to let the bot harvest the fields it tends and to keep it from tilling someone's ground; stuck
 * recovery, to let a bot that is shut in take down what it built by itself; and collecting, to say why it left a block
 * alone (library/left_alone.js).
 */
export const PROTECTOR = defineSlot({ name: 'protector', about: 'Says whose blocks the bot may break, and takes a say from another module' });
