// SPDX-License-Identifier: CC0-1.0
// What this module offers (docs/framework.md).
import { defineSlot } from '../framework/index.js';

/**
 * Where a player in view looks now: `(username)` answers "at (10, 64, -3), looking north and down, at oak_log (12,
 * 63, -8)", or null for one who isn't in view. Asked by `!entities`.
 */
export const PLAYER_LOOK = defineSlot({ name: 'player_look', about: 'Where a player in view stands, which way they look, and at what' });
