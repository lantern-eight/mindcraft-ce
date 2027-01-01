// SPDX-License-Identifier: CC0-1.0
// Where the agent's modules meet over what the bot may know (docs/framework.md).
import { definePipeline, defineSlot } from '../framework/index.js';

/**
 * The rules of sight the bot plays under (rules.js `sightRules`, with whatever else the policy holds). Fair play
 * answers with its policy. With no answer nothing limits what the bot may know, and a module that looks for
 * itself (world memory's recorder, routing's legs) goes by rules of its own.
 */
export const SIGHT_RULES = defineSlot({ name: 'sight_rules', about: 'The rules of sight the bot plays under' });

/**
 * What the bot perceives under those rules in the world it is in now (perception.js `createPerception`), or
 * null: before the first spawn, and when no rules are in force. It is another one in each world and dimension,
 * so ask each time and keep none. World memory answers when it is on, since the perception then answers from
 * what memory holds too; otherwise whoever answers the rules does.
 */
export const PERCEPTION = defineSlot({ name: 'perception', about: 'What the bot perceives, under the rules of sight, where it is now' });

/**
 * What the bot hears, where sounds are part of what it perceives: `onHeard(listener)` calls `listener(sound)` for
 * each sound from now on (a direction and a rough distance, never a position) and returns what stops it, and
 * `lines()` are the sounds heard lately whose source is not in view, worded for the model. It stays the same
 * through every world and dimension. With no answer the bot goes by sight alone.
 */
export const HEARING = defineSlot({ name: 'hearing', about: 'What the bot hears: each sound as it comes, and the sounds heard lately in words' });

/**
 * What else a look round tells (the !lookAround command), after who is about and how the land lies: `({ since })`
 * answers lines of text, each short, of what the bot saw since then. A module puts its lines before those of `next(look)`,
 * so the bands are read in their order.
 * - `places`: what stands about that is worth walking to. `openings`: ways on that are no open land, such as a cave.
 */
export const LOOK_ROUND = definePipeline({ name: 'look_round', about: 'What a look round tells, line by line', bands: ['places', 'openings'], sync: true });
