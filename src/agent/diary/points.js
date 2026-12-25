// SPDX-License-Identifier: CC0-1.0
// What the bot's diary offers its other modules (docs/framework.md).
import { defineSlot } from '../framework/index.js';

/**
 * The diary of the world the bot is in (book.js `createDiary`): what happened (`today`, `latest`, `search`), and what it
 * thought it would like to do some time (`ideas`, `dropIdea`). With no answer it keeps none.
 */
export const DIARY = defineSlot({ name: 'diary', about: 'The bot\'s diary of the world it is in' });
