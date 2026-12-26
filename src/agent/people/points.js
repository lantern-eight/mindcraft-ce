// SPDX-License-Identifier: CC0-1.0
// What the bot's book of people offers its other modules (docs/framework.md).
import { defineSlot } from '../framework/index.js';

/**
 * The people the bot knows (book.js `createPeople`): who they are to it (`standing`, `about`, `known`), what they do as
 * they do it (`events`), and what is written down of them (`note`, `treated`). With no answer it knows nobody.
 */
export const PEOPLE = defineSlot({ name: 'people', about: 'The people the bot knows, and what they are to it' });
