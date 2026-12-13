// SPDX-License-Identifier: CC0-1.0
// What farming offers the other modules.
import { defineSlot } from '../framework/index.js';

/**
 * Whose a remembered field is: `(field: {min, max}) => string|null`, a few words ("Alex's field") for the field
 * whose crops span that box, or null when nobody has said.
 *
 * World memory remembers fields (what grows where, how much was ripe) but not whose they are: that is what
 * farming's field book was told. `!recall` asks here, so neither module needs the other to be on. With farming
 * off, nothing is said of owners.
 */
export const FIELD_OWNERS = defineSlot({ name: 'field_owners', about: 'Whose a remembered field is, in a few words', fallback: () => null });
