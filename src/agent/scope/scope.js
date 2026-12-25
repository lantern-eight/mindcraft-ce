// SPDX-License-Identifier: CC0-1.0
// Which world, and which dimension of it, the bot is in. World memory, the chest book, the field book and
// smelting's jobs are each kept one per scope.
import settings from '../settings.js';

/**
 * The scope: which world, and which dimension of it, the bot is in. Memory and the chest book are kept
 * one per scope.
 *
 * A world is named by the `world_id` setting, or else by its seed as the server shares it (hashed). Not by
 * the server's address: a world opened to LAN gets a new port every session, and memory keyed by the address
 * started empty each time, losing chest owners players had told the bot about, which it can't see again for
 * itself. Java Edition 26.4 shares no seed: there the world's spawn point and the server's host name it
 * (java_world_name.js). Only when there is nothing to go by (some servers hide the seed by sending zero) is the
 * address used, as the one thing that tells worlds apart.
 */
export function scopeOf(bot, config = settings) {
    const dimension = bot.game?.dimension || 'unknown';
    const seed = bot.worldIdentity && !/^[0,]+$/.test(String(bot.worldIdentity)) ? String(bot.worldIdentity) : null;
    const world = config.world_id || seed;
    return world ? `world:${world}/${dimension}` : `${config.host}:${config.port}/unknown/${dimension}`;
}

/** The world a scope is in, whatever dimension of it: for what is one in all of them. */
export const worldOf = scope => scope.replace(/\/[^/]*$/, '');

/**
 * Whether `old` is how `scope` used to be written, before scopes left out the address:
 * `host:port/<world>/<dimension>` for the same world and dimension, at any address.
 */
export function isFormerScope(old, scope) {
    const match = /^world:(.+)\/([^/]+)$/.exec(scope);
    if (!match || old.startsWith('world:')) return false;
    const [, world, dimension] = match;
    return old.endsWith(`/${world}/${dimension}`) && old.slice(0, -(world.length + dimension.length + 2)).includes(':');
}
