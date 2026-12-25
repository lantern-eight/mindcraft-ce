// SPDX-License-Identifier: CC0-1.0
// What death recovery offers the other modules (docs/framework.md).
import { defineSlot } from '../framework/index.js';

/**
 * The bed the bot comes back at when it dies, as far as it knows: `() => {x, y, z}|null`, in the dimension the bot is
 * in. It is the last bed it slept in, or set its respawn point with, until a death shows that it no longer holds. With
 * no answer nobody keeps it.
 */
export const RESPAWN_BED = defineSlot({ name: 'respawn_bed', about: 'The bed the bot comes back at when it dies', fallback: () => null });
