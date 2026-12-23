// SPDX-License-Identifier: CC0-1.0
// The bot's lights and an ice cave's icicles.
//
// A hanging icicle breaks off and falls once a light reaches 5 in its own cell, and a falling icicle can kill
// (the rule and its numbers: src/agent/legs/icicle_falls.js). So the torch mode keeps its torch away from
// icicles it would bring down (world.shouldPlaceTorch), a light the bot is told to place is placed and the bot
// says what it did (skills.placeBlock), and a bot with nothing to do steps out from under an icicle that a
// light has lit (the self_preservation mode).
//
// What the bot knows is asked through world.js's own searches, so with fair play on it is what the bot has
// seen.

import { Vec3 } from 'vec3';
import { worldQueries } from './world_queries.js';
import { editionOf } from '../edition/index.js';
import { MELT_LIGHT, broughtDown, canFall } from '../legs/icicle_falls.js';

/** The light a block gives where it is set down, by the name of the block or of the item that places it. */
export function lightOf(registry, name) {
    const block = String(name ?? '').replace(/^minecraft:/, '').replace(/\[.*$/, '');
    if (block === 'lava_bucket') return registry?.blocksByName?.lava?.emitLight ?? 15;
    return registry?.blocksByName?.[block]?.emitLight ?? 0;
}

/**
 * The world as the bot knows it, in this file's terms: world.js's own block reader, so with fair play on a
 * cell the bot hasn't seen is unknown, lets light through and lets an icicle fall through.
 * @param {object} bot
 * @returns {object} hangsAt, holdsAt, opacityAt and openAt, as icicle_falls.js asks them
 */
export function knownWorld(bot) {
    const queries = worldQueries(bot), registry = bot.registry;
    const edition = editionOf(registry);
    const cell = new Map();
    const at = (x, y, z) => {
        const k = `${x},${y},${z}`;
        if (!cell.has(k)) cell.set(k, queries.believedAt(bot, new Vec3(x, y, z)) ?? null);
        return cell.get(k);
    };
    return {
        // An icicle the bot only remembers is known by its name alone, not which way it points (world memory
        // keeps no state for it): it is taken to hang, as nearly all do, and an icicle only grows downward.
        hangsAt: (x, y, z) => { const block = at(x, y, z); return block?.name === 'icicle' && (block.rememberedAt !== undefined || edition.hangs(block)); },
        holdsAt: (x, y, z) => { const block = at(x, y, z); return block && block.rememberedAt === undefined ? edition.holdsToRoof(block) : null; },
        opacityAt: (x, y, z) => { const block = at(x, y, z); return block ? registry?.blocksByName?.[block.name]?.filterLight ?? 0 : 0; },
        openAt: (x, y, z) => { const block = at(x, y, z); return !block || block.boundingBox === 'empty'; },
    };
}

/**
 * The hanging icicles a light would bring down if it stood at a spot (or does, standing there), from what the
 * bot knows. None where the game has no icicles.
 *
 * @param {object} bot
 * @param {{x: number, y: number, z: number}} position - where the light stands
 * @param {string|number} [light] - the block that gives it (or the item that places it), or the light itself
 * @returns {Array<{x: number, y: number, z: number, light: number}>} the pieces, nearest the light first
 */
export function iciclesBroughtDownBy(bot, position, light = 'torch') {
    const icicle = bot?.registry?.blocksByName?.icicle;
    if (!icicle || !position) return [];
    const level = typeof light === 'number' ? light : lightOf(bot.registry, light);
    if (!(level > MELT_LIGHT)) return [];      // a light of 5 melts only in its own cell, where no icicle is
    const at = new Vec3(Math.floor(position.x), Math.floor(position.y), Math.floor(position.z));
    let icicles = [];
    try {
        icicles = worldQueries(bot).findBlocks(bot, { matching: [icicle.id], point: at, maxDistance: level - MELT_LIGHT + 1, count: 512 }) ?? [];
    } catch { /* nothing known near: nothing to bring down */ }
    if (!icicles.length) return [];
    return broughtDown(at, level, icicles, knownWorld(bot));
}

/**
 * What to say after a light was set down where it brings icicles down, for the one who asked for it: a light
 * the bot was told to place is theirs to decide on, so it is placed and they are told. Nothing where no icicle
 * the bot has seen is lit.
 *
 * @param {object} bot
 * @param {string} block - the block set down, or the item that placed it
 * @param {{x: number, y: number, z: number}} position - where
 * @returns {string} a sentence with a space before it, or ''
 */
export function litIciclesNote(bot, block, position) {
    let pieces = [];
    try { pieces = iciclesBroughtDownBy(bot, position, block); } catch { /* a note, never a failed placement */ }
    if (!pieces.length) return '';
    // one icicle may be lit in several of its pieces: count the icicles, by the column they hang in
    const columns = new Set(pieces.map(piece => `${piece.x},${piece.z}`)).size;
    const near = pieces[0];
    return ` Its light reaches ${columns === 1 ? 'a hanging icicle' : `${columns} hanging icicles`} (${columns === 1 ? '' : 'the nearest '}at ${near.x}, ${near.y}, ${near.z}):`
        + ' a lit icicle breaks off and falls within a few minutes, and hurts badly whoever it lands on. Keep out from under'
        + ` ${columns === 1 ? 'it' : 'them'}, or break the light to keep ${columns === 1 ? 'it' : 'them'} up.`;
}

/** How far over the bot's head an icicle is looked for: a cave's roof it can have seen. */
const OVERHEAD = 24;

/**
 * The hanging icicle over the bot that a light will bring down on it, if there is one: a piece that can fall,
 * straight over a cell the bot's body is in with nothing between, lit to 5 or more by a light the bot has
 * seen. A falling icicle hurts by 6 a block, and the only thing to do about one is not to be under it.
 *
 * @param {object} bot
 * @returns {{x: number, y: number, z: number, light: number}|null} the lit piece, or null
 */
export function litIcicleOver(bot) {
    const registry = bot?.registry, icicle = registry?.blocksByName?.icicle, feet = bot?.entity?.position;
    if (!icicle || !feet) return null;
    const world = knownWorld(bot);
    // the cells a body 0.6 wide stands in: one, or two or four on a line between cells
    const columns = new Map();
    for (const dx of [-0.3, 0.3]) for (const dz of [-0.3, 0.3]) columns.set(`${Math.floor(feet.x + dx)},${Math.floor(feet.z + dz)}`, [Math.floor(feet.x + dx), Math.floor(feet.z + dz)]);
    const y0 = Math.floor(feet.y);
    const pieces = [];
    for (const [x, z] of columns.values()) {
        let y = y0 + 1;
        while (y <= y0 + OVERHEAD && !world.hangsAt(x, y, z) && world.openAt(x, y, z)) y++;
        for (; world.hangsAt(x, y, z); y++) if (canFall(world, x, y, z)) pieces.push({ x, y, z });
    }
    if (!pieces.length) return null;
    const lights = Object.values(registry.blocksByName).filter(block => (block.emitLight ?? 0) > MELT_LIGHT);
    const tip = pieces[0];
    let lamps = [];
    try {
        lamps = worldQueries(bot).findBlocks(bot, { matching: lights.map(block => block.id), point: new Vec3(tip.x, tip.y, tip.z), maxDistance: 15 - MELT_LIGHT + 4, count: 64 }) ?? [];
    } catch { /* no light known */ }
    for (const lamp of lamps) {
        const level = lightOf(registry, worldQueries(bot).believedAt(bot, new Vec3(lamp.x, lamp.y, lamp.z))?.name);
        const lit = broughtDown(lamp, level, pieces, world);
        if (lit.length) return lit[0];
    }
    return null;
}
