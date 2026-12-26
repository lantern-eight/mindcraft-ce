// SPDX-License-Identifier: CC0-1.0
// What Minecraft itself counted of a player, read from a saved Java world: how far it walked, what it mined, made and
// killed, and the advancements it has. A Bedrock world keeps no such counts.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const json = file => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };
const bare = name => name.replace(/^minecraft:/, '');
const sum = counts => Object.values(counts ?? {}).reduce((total, n) => total + n, 0);
const top = (counts, most = 5) => Object.entries(counts ?? {}).sort((a, b) => b[1] - a[1]).slice(0, most).map(([name, n]) => [bare(name), n]);

/** A player's ID on a server without accounts (`online-mode=false`), which it makes from the name. */
export function offlineId(name) {
    const hash = createHash('md5').update(`OfflinePlayer:${name}`).digest();
    hash[6] = (hash[6] & 0x0f) | 0x30;
    hash[8] = (hash[8] & 0x3f) | 0x80;
    return hash.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

/** A kind of a player's files: under `players/` in today's worlds, and right in the world's folder in older ones. */
function playerFile(world, kind, name) {
    const folder = [path.join(world, 'players', kind), path.join(world, kind)].find(existsSync);
    if (!folder) return null;
    const own = path.join(folder, `${offlineId(name)}.json`);
    if (existsSync(own)) return own;
    // With accounts the ID is the account's, which only the server knows. A world one player was in has one file.
    const files = readdirSync(folder).filter(file => file.endsWith('.json'));
    return files.length === 1 ? path.join(folder, files[0]) : null;
}

/**
 * @param {string} world - the world's folder
 * @param {string} name - the player's
 * @returns {object|null} null when the world has no counts of that player
 */
export function gameStats(world, name) {
    const stats = json(playerFile(world, 'stats', name) ?? '')?.stats;
    if (!stats) return null;
    const custom = stats['minecraft:custom'] ?? {};
    // Every way of moving is a count of its own, in centimeters. A fall is no travel.
    const moved = Object.entries(custom).filter(([key]) => key.endsWith('_one_cm') && !key.endsWith('fall_one_cm'));
    const advancements = json(playerFile(world, 'advancements', name) ?? '') ?? {};
    return {
        movedBlocks: Math.round(moved.reduce((total, [, cm]) => total + cm, 0) / 100),
        mined: sum(stats['minecraft:mined']), minedMost: top(stats['minecraft:mined']),
        crafted: sum(stats['minecraft:crafted']), killed: sum(stats['minecraft:killed']), killedMost: top(stats['minecraft:killed']),
        slept: custom['minecraft:sleep_in_bed'] ?? 0, damageTaken: Math.round((custom['minecraft:damage_taken'] ?? 0) / 10),
        // A recipe the game unlocks is an advancement too, and says nothing.
        advancements: Object.entries(advancements).filter(([key, value]) => value?.done && !key.includes('recipes/')).map(([key]) => bare(key)),
    };
}
