// SPDX-License-Identifier: CC0-1.0
// Where world.js gets its block and entity searches from.
//
// Every search in world.js (nearest blocks, nearby entities, the block at a spot) goes through the bot's
// world queries, a slot (docs/framework.md). With no module answering it they read the bot directly, exactly as
// Mindcraft always has. A module can answer with others, for example ones that know only what the bot has
// actually seen, and every caller of world.js (commands, skills, reflexes, prompts) follows without being edited.
//
// The slot lives here rather than in world.js on purpose: world.js is handed to generated code, so a way of
// answering there would let that code put the raw queries back.
import { ask, defineSlot } from '../framework/index.js';

const rawQueries = Object.freeze({
    /** Positions of matching blocks, nearest first (mineflayer's findBlocks options). */
    findBlocks: (bot, options) => bot.findBlocks(options),
    /** The block at a position, or null. */
    blockAt: (bot, position) => bot.blockAt(position),
    /**
     * What the bot believes fills a cell, for planning a move there: like blockAt, but open space the bot
     * has seen and remembers comes back as air, where blockAt says nothing. Null: never seen. The raw answer
     * is the live block.
     */
    believedAt: (bot, position) => bot.blockAt(position),
    /** Every entity the bot knows about, itself included. */
    entities: (bot) => Object.values(bot.entities),
    /** The nearest entity (not the bot itself) that matches. */
    nearestEntity: (bot, match) => bot.nearestEntity(match),
    /**
     * Whether one side of a block is in view, for choosing which side to place a block against. `face` is
     * a unit step out of that side. Stock Mindcraft never asked, so the raw answer is always yes.
     */
    seesFace: (_bot, _position, _face) => true,
    /**
     * Why blockAt has no block for a spot: 'unloaded', no chunk is there, or 'unseen', the bot hasn't seen it.
     * Raw, a missing block is always a chunk that isn't loaded.
     */
    whyNoBlock: (_bot, _position) => 'unloaded',
});

/**
 * A bot's world queries: the methods above, `(bot, ...) => answer`. An answer may hold only some of them: the
 * rest stay the raw ones.
 */
export const WORLD_QUERIES = defineSlot({
    name: 'world_queries',
    about: 'The block and entity searches behind world.js',
    fallback: rawQueries,
    merge: (raw, given) => Object.freeze({ ...raw, ...given }),
});

/** The queries world.js asks for this bot. */
export function worldQueries(bot) {
    return ask(bot, WORLD_QUERIES);
}
