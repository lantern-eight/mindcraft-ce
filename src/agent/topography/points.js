// SPDX-License-Identifier: CC0-1.0
// What the map's feed asks of the agent's modules (docs/framework.md).
import { defineSlot } from '../framework/index.js';

/**
 * Where the map's feed takes its chunks from when it may not send, or can't read, the ones the server sent the bot:
 * a chunk source, as `Feed` (feed.js) describes one. World memory answers, with what the bot has seen.
 *
 * Asked by `chunkSourceFor` (chunk_source.js), which says when that is. With no answer the map is sent nothing then:
 * the server's chunks are never the fallback, since they hold what is behind every wall.
 */
export const MAP_SOURCE = defineSlot({ name: 'map_source', about: 'Where the map\'s chunks come from when the server\'s may not be sent' });
