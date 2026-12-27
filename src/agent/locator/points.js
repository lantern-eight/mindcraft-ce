// SPDX-License-Identifier: CC0-1.0
// Where the agent's modules meet over players the bot can't see (docs/framework.md).
import { defineSlot } from '../framework/index.js';

/**
 * The players the bot knows of without seeing them: `() => string[]`, a line for each, from the locator bar or from a name
 * tag that shows through what is between them. A direction and a rough distance, never a position. A player on neither is
 * not told of. With no answer nothing is said.
 */
export const OUT_OF_VIEW = defineSlot({ name: 'out_of_view', about: 'The players the bot knows of without seeing them, in words' });
