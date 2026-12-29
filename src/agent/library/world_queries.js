// SPDX-License-Identifier: CC0-1.0
// Where world.js gets its block and entity searches from.
//
// Every search in world.js (nearest blocks, nearby entities, the block at a spot) goes through the bot's
// world queries, a slot (docs/framework.md). With no module answering it they read the bot directly, exactly as
// Mindcraft always has. A module can answer with others, for example ones that know only what the bot has
// actually seen, and every caller of world.js (commands, skills, reflexes, prompts) follows without being edited.
// The answer is each bot's own: one bot under fair play leaves another, in the same process, reading as before.
//
// The slot lives here rather than in world.js on purpose: world.js is handed to generated code, so a way of
// answering there would let that code put the raw queries back.
import { Vec3 } from 'vec3';
import { ask, defineSlot } from '../framework/index.js';

// A spot as mineflayer reads one. The fair queries take any {x, y, z}, and so do the callers that plan moves
// cell by cell; mineflayer's blockAt needs a Vec3.
const spot = position => (position && typeof position.floored !== 'function' ? new Vec3(position.x, position.y, position.z) : position);

const rawQueries = Object.freeze({
    /** Positions of matching blocks, nearest first (mineflayer's findBlocks options). */
    findBlocks: (bot, options) => (typeof bot?.findBlocks === 'function' ? bot.findBlocks(options) : []),
    /** The block at a position, or null. */
    blockAt: (bot, position) => (typeof bot?.blockAt === 'function' ? bot.blockAt(spot(position)) : null),
    /**
     * What the bot believes fills a cell, for planning a move there: like blockAt, but open space the bot
     * has seen and remembers comes back as air, where blockAt says nothing. Null: never seen. The raw answer
     * is the live block.
     */
    believedAt: (bot, position) => (typeof bot?.blockAt === 'function' ? bot.blockAt(spot(position)) : null),
    /** Every entity the bot knows about, itself included. */
    entities: (bot) => Object.values(bot?.entities ?? {}),
    /** The nearest entity (not the bot itself) that matches. */
    nearestEntity: (bot, match) => (typeof bot?.nearestEntity === 'function' ? bot.nearestEntity(match) : null),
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
 * rest stay the raw ones. One that holds one of the two block readers answers the other with it too, so a
 * caller of either never reads the bot directly past it.
 */
export const WORLD_QUERIES = defineSlot({
    name: 'world_queries',
    about: 'The block and entity searches behind world.js',
    fallback: rawQueries,
    merge: (raw, given) => {
        const merged = { ...raw, ...given };
        if (typeof given.blockAt === 'function' && typeof given.believedAt !== 'function') merged.believedAt = given.blockAt;
        if (typeof given.believedAt === 'function' && typeof given.blockAt !== 'function') merged.blockAt = given.believedAt;
        return Object.freeze(merged);
    },
});

// The parts of a block's state that say how it was placed.
export const TURNS = ['facing', 'half', 'type', 'axis', 'hanging', 'part', 'face'];
/**
 * A block's properties, for telling of them. A block the bot only remembers by its name stands in its default state, which
 * nobody saw there: then there are none, and `unsure` says whether it is a kind that can be turned.
 * @returns {{properties: object, unsure: boolean}}
 */
export function statesSeen(block) {
    const properties = block?.getProperties?.() ?? {};
    if (block?.rememberedAt === undefined || block.stateRemembered !== false) return { properties, unsure: false };
    return { properties: {}, unsure: TURNS.some(key => properties[key] !== undefined) };
}

/** The queries world.js asks for this bot. */
export function worldQueries(bot) {
    return ask(bot, WORLD_QUERIES);
}
