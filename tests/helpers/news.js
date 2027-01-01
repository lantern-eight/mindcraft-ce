// SPDX-License-Identifier: CC0-1.0
// What a model reads, for a test of what goes under it: a result's own additions, and the bot's news (src/agent/turn/news.js).
import { readByModel, withNews } from '../../src/agent/turn/result.js';

/** A command's words, or a tool result, as `reader` reads them. Its news is told by it. */
export const asRead = (agent, result, reader = 'task') => withNews(agent, reader, readByModel(agent, result));
