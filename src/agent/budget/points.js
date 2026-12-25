// SPDX-License-Identifier: CC0-1.0
// Who says that a usage limit was reached (docs/framework.md).
import { defineSlot } from '../framework/index.js';

/**
 * Called when a request was refused because a usage limit (`usage_budget`) is reached, by the code that would tell the
 * player: `() => void`. Whoever answers has it said, once for each pause, and the caller says nothing. With no answer
 * the caller says it itself, at every request.
 */
export const BUDGET_VOICE = defineSlot({ name: 'budget_voice', about: 'Who says that a usage limit was reached' });
