// SPDX-License-Identifier: CC0-1.0
// What nights offers the other modules (docs/framework.md).
import { defineSlot } from '../framework/index.js';

/** Whether the bot is shut in a shelter it made or found for the night: `() => boolean`. With no answer it never is. */
export const SHUT_IN = defineSlot({ name: 'shut_in', about: 'Whether the bot is shut in a shelter for the night', fallback: () => false });
