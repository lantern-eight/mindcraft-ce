// SPDX-License-Identifier: CC0-1.0
// What the live log offers the other modules (docs/framework.md).
import { defineSlot } from '../framework/index.js';

/**
 * Puts a line of a module's own in the live log: `(type, { text, status }) => void`. The page shows the type before the
 * text. With no answer there is no live log.
 */
export const LOG_LINE = defineSlot({ name: 'log_line', about: 'Puts a line in the live log' });
