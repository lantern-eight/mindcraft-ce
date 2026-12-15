// SPDX-License-Identifier: CC0-1.0
// What world memory offers the agent's other modules (docs/framework.md).
import { defineSlot } from '../framework/index.js';

/**
 * World memory's handle for the bot (handle.js says what can be asked of it), or null when world memory is off.
 * It is answered when the agent's modules are set up, before the bot's first spawn, so that a module can tell
 * then whether memory will be there.
 */
export const WORLD_MEMORY = defineSlot({ name: 'world_memory', about: 'World memory\'s handle: what the bot remembers, and what is asked of it' });

// ---- What memory asks of the modules round it ----
//
// Memory stands by itself: it imports none of this fork's other features. What it can use of them it asks
// here, and each fallback is what it does when nobody answers.

/**
 * What a spot costs a way the bot remembers: `(point: {x, y, z}) => number`. A way that leads deeper into a
 * dearer place (a danger zone, a place the bot's legs turned back from) is left to ordinary travel, which goes
 * round it. Routing answers. With no answer every spot costs nothing.
 */
export const WAY_PRICE = defineSlot({ name: 'way_price', about: 'What a spot costs a way the bot remembers', fallback: () => 0 });

/**
 * Whether the bot's legs turned back from a spot and go round it for now: `(point: {x, y, z}) => boolean`. A way
 * that ends in such a place is left to ordinary travel. Routing answers. With no answer, none.
 */
export const GIVEN_UP = defineSlot({ name: 'given_up', about: 'Whether the bot\'s legs turned back from a spot', fallback: () => false });

/**
 * Why a remembered block may not be dug, being someone's: `(cell: {x, y, z, name}) => string|null`. A way
 * blocked by someone's block makes the rest of the trip dig nothing. The good-neighbor rules answer. With no
 * answer no block is anyone's.
 */
export const BLOCK_OWNER = defineSlot({ name: 'block_owner', about: 'Why a remembered block may not be dug, being someone\'s', fallback: () => null });

/**
 * Whether a block the bot just placed is to stay (a wall, a chest) or only got it somewhere and may be taken
 * down again (a pillar, a bridge): `(block) => 'kept'|'temporary'`. A kept block is tagged with the player who
 * asked for it. The good-neighbor rules answer. With no answer every block the bot places is temporary.
 */
export const PLACEMENT_KIND = defineSlot({ name: 'placement_kind', about: 'Whether a block the bot placed is to stay', fallback: () => 'temporary' });

/**
 * Whose a remembered field is: `(field: {min, max}) => string|null`, a few words ("Alex's field") for the field
 * whose crops span that box, or null when nobody has said.
 *
 * World memory remembers fields (what grows where, how much was ripe) but not whose they are: that is what
 * farming's field book was told, and farming answers. `!recall` asks here, so neither module needs the other to
 * be on. With no answer, nothing is said of owners.
 */
export const FIELD_OWNERS = defineSlot({ name: 'field_owners', about: 'Whose a remembered field is, in a few words', fallback: () => null });

/**
 * Whose a remembered chest is: `(thing: {x, y, z, name}) => string|null`, a word or two ("Alex's", "your own",
 * "shared", "loot", "unclaimed"), or null for a thing that is no chest.
 *
 * World memory remembers chests and what was in the ones the bot opened, but not whose they are: that is what
 * chest sorting's chest book was told, and chest sorting answers. `!recall` asks here, so neither module needs the
 * other to be on. With no answer, nothing is said of owners.
 */
export const CHEST_OWNERS = defineSlot({ name: 'chest_owners', about: 'Whose a remembered chest is, in a word or two', fallback: () => null });
