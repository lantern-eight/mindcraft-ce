// SPDX-License-Identifier: CC0-1.0
// The legs the bot walks on, as the skills and the modules ask for them (docs/framework.md).
import { ask, defineSlot } from '../framework/index.js';

/**
 * The bot's fair legs (fair_legs.js): `() => legs|null`, the ones it has now, or null while it walks as stock. They
 * plan its routes over what it may know, look at the way ahead (`lookAhead`), tell when it is underground and what
 * they take a cell for (`believed`), and go round a place they were told to (`shun`). Routing answers, and the bot has
 * them from its first spawn until it leaves the server. With no answer it has none. Ask through `fairLegsOf`.
 */
export const LEGS = defineSlot({ name: 'legs', about: 'The legs that plan the bot\'s routes over what it may know', fallback: () => null });

/** The fair legs of a bot, or null when it plans as stock Mindcraft does. */
export const fairLegsOf = bot => ask(bot, LEGS)();
