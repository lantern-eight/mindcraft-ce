// SPDX-License-Identifier: CC0-1.0
// How a shelter's cells read (plan.js), from the blocks as the bot knows them, and which items it closes one with.
import Vec3 from 'vec3';
import { ask } from '../framework/index.js';
import { getNearestBlocksWhere } from '../library/world.js';
import { worldQueries } from '../library/world_queries.js';
import { PROTECTOR } from '../neighbor/points.js';
import { javaNameOf } from '../../utils/mcdata.js';
import { DIRECTIONS, openSides, pocketGaps } from './plan.js';

const AIR = new Set(['air', 'cave_air', 'void_air']);
const FALLING = /^(sand|red_sand|gravel|suspicious_\w+|\w*concrete_powder|\w*anvil|dragon_egg|scaffolding|pointed_dripstone)$/;
const FLUID = /^(flowing_)?(water|lava)$|^(bubble_column|seagrass|tall_seagrass|kelp|kelp_plant)$/;
// Open to a body, and no place for one.
const HURTS = /fire|magma|cactus|campfire|sweet_berry|powder_snow|wither_rose|cobweb|portal/;

/** Whether a block fills its whole cell. */
function whole(block) {
    if (block.boundingBox !== 'block') return false;
    const shape = block.shapes?.length === 1 ? block.shapes[0] : null;
    return !block.shapes || (Boolean(shape) && shape[0] <= 0 && shape[1] <= 0 && shape[2] <= 0 && shape[3] >= 1 && shape[4] >= 1 && shape[5] >= 1);
}

/** What a cell with this block in it is to a shelter: see plan.js. Null is a block the bot knows nothing of. */
export function kindOf(block) {
    if (!block?.name) return 'unknown';
    const name = javaNameOf(block.name);
    if (AIR.has(name)) return 'open';
    if (FLUID.test(name) || block.isWaterlogged) return 'fluid';
    if (HURTS.test(name)) return 'other';
    if (FALLING.test(name)) return 'falling';
    if (block.boundingBox === 'empty') return 'open';
    return whole(block) ? 'solid' : 'other';
}

// The ground that drops a block to build with, dug with a tool that takes it. Clay, snow and ice don't.
const GIVES = /^(dirt|grass_block|coarse_dirt|podzol|mycelium|rooted_dirt|mud|moss_block|pale_moss_block|stone|cobblestone|granite|diorite|andesite|deepslate|cobbled_deepslate|tuff|calcite|dripstone_block|sandstone|red_sandstone|\w*terracotta|netherrack|basalt|smooth_basalt|blackstone|end_stone|sulfur|cinnabar)$/;

// What a shelter is closed with, the cheapest first: whole blocks that stay where they are put and nobody misses.
const CLOSERS = [/^dirt$/, /^(coarse_dirt|rooted_dirt|mud|podzol|mycelium|grass_block|moss_block)$/, /^(cobblestone|cobbled_deepslate|netherrack|blackstone|tuff|andesite|diorite|granite|basalt|end_stone|calcite|stone|deepslate|dripstone_block)$/,
    /^(sandstone|red_sandstone)$|terracotta$/, /_planks$/, /_(log|stem|wood)$/, /_wool$/, /^(stone_bricks|bricks|glass)$/];
const rank = item => CLOSERS.findIndex(kind => kind.test(javaNameOf(item.name)));

/** The items in the bag a shelter can be closed with, the ones to use first in front. */
export const closers = bot => bot.inventory.items().filter(item => rank(item) >= 0).sort((a, b) => rank(a) - rank(b));
/** How many blocks that is. */
export const closerCount = bot => closers(bot).reduce((sum, item) => sum + item.count, 0);

/**
 * Reads cells for a plan: `(cell) => { kind, free, ms, gives }`. For a solid block, whether the bot may dig it (whose it
 * is, neighbor/points.js), how long its best tool takes, and whether that gives a block to build with.
 */
export function cellReader(bot) {
    const refusal = block => ask(bot, PROTECTOR)?.refusal(block) ?? null;
    return cell => {
        const block = worldQueries(bot).believedAt(bot, new Vec3(cell.x, cell.y, cell.z));
        const kind = kindOf(block);
        if (kind !== 'solid') return { kind };
        const tool = bot.pathfinder?.bestHarvestTool?.(block)?.type ?? null;
        const digs = block.diggable !== false && typeof block.digTime === 'function';
        return {
            kind, free: digs && !refusal(block),
            ms: digs ? block.digTime(tool, false, false, false, [], bot.entity?.effects ?? {}) : Infinity,
            gives: digs && GIVES.test(javaNameOf(block.name)) && Boolean(block.canHarvest(tool)),
        };
    };
}

const isLeaves = block => /_leaves$|^leaves/.test(javaNameOf(block.name));
const SKY = 24; // blocks over the bot that are looked at for a roof

const blockIn = (bot, { x, y, z }) => worldQueries(bot).believedAt(bot, new Vec3(x, y, z));
const BED = /(^|_)bed$/;
/** The cell the bot is in. Asleep on Bedrock Edition it reads as in the ground under its bed: the bed's cell is meant. */
function feetOf(bot) {
    const p = bot.entity.position, cell = { x: Math.floor(p.x), y: Math.floor(p.y + 0.01), z: Math.floor(p.z) };
    const over = { ...cell, y: cell.y + 1 };
    return bot.isSleeping && BED.test(blockIn(bot, over)?.name ?? '') ? over : cell;
}

/** Whether nothing but leaves is known over a cell, from `from` up. The first `seen` cells of that have to be known to be open. */
function skyOver(bot, { x, y, z }, { from = 2, seen = 0 } = {}) {
    for (let up = from; up <= SKY; up++) {
        const block = blockIn(bot, { x, y: y + up, z }), kind = kindOf(block);
        if (kind === 'unknown' && up < from + seen) return false;
        if (!['open', 'unknown'].includes(kind) && !isLeaves(block)) return false;
    }
    return true;
}

/** Whether the bot stands in the open: it knows of nothing over its head but leaves. */
export const underOpenSky = bot => skyOver(bot, feetOf(bot));

const LAMP = /torch$|lantern$|glowstone|shroomlight|redstone_lamp|froglight$|^(jack_o_lantern|campfire|soul_campfire|sea_lantern|beacon|end_rod)$|candle$/;
const isLamp = block => Boolean(block?.name) && LAMP.test(javaNameOf(block.name)) && !/^redstone_(wall_)?torch$/.test(javaNameOf(block.name));

/** Whether a lamp the bot has seen lights the spot: mobs don't come up near one. */
export const lampNear = (bot, within = 6) => getNearestBlocksWhere(bot, isLamp, within, 1).length > 0;

const ROOM = 300;     // cells of a room looked over
const NICHE = 12;     // cells: a room this small is safe without a lamp
const DOOR = /door$/;

const WAY = 6;        // steps: how far off the open air may be for the spot to count as open to it

/** Whether the open air is a few steps from the bot, through cells `tall` high that nothing closes. */
function leadsOut(bot, tall) {
    const passes = cell => { const block = blockIn(bot, cell); return kindOf(block) === 'open' || Boolean(block?.name && DOOR.test(block.name) && stands(block)); };
    const fits = cell => passes(cell) && (tall < 2 || passes({ ...cell, y: cell.y + 1 }));
    const start = feetOf(bot), keyOf = c => `${c.x},${c.y},${c.z}`, seen = new Set([keyOf(start)]);
    let edge = [start];
    for (let step = 0; step < WAY && edge.length; step++) {
        const next = [];
        for (const cell of edge) {
            for (const [dx, dy, dz] of [...DIRECTIONS.map(d => [d.x, 0, d.z]), [0, 1, 0], [0, -1, 0]]) {
                const to = { x: cell.x + dx, y: cell.y + dy, z: cell.z + dz };
                if (seen.has(keyOf(to))) continue;
                seen.add(keyOf(to));
                if (!fits(to)) continue;
                // Under a ceiling the bot has not looked at, it can't say.
                if (skyOver(bot, to, { from: tall, seen: 2 })) return true;
                next.push(to);
            }
        }
        edge = next;
    }
    return false;
}

const kinds = bot => { const known = new Map(); return cell => { const key = `${cell.x},${cell.y},${cell.z}`; if (!known.has(key)) known.set(key, { kind: kindOf(blockIn(bot, cell)) }); return known.get(key); }; };

/** What is open of the pocket the bot stands in (plan.js), or null when it stands in none. */
export const gapsOf = bot => pocketGaps(kinds(bot), feetOf(bot));
/** Which ways the bot's spot is open, in words. */
export const openWays = bot => openSides(kinds(bot), feetOf(bot));

/**
 * Whether what walks about outside can come at the bot: it is under the open sky, or under a roof with a side open to
 * it. A spot lit by a lamp under a roof doesn't count, and neither does one deep in the ground: night changes nothing
 * there. Out of a room a mob needs a way as high as itself. Of a pocket one body wide, any hole counts.
 */
export const inTheOpen = bot => underOpenSky(bot) || (!lampNear(bot) && leadsOut(bot, gapsOf(bot) ? 1 : 2));

/**
 * Whether the bot is in a closed room, as far as it knows: walls, a roof and shut doors all round, with a lamp in it
 * unless it is only a niche. Corners it never looked into don't count against it, while they are few.
 */
export function closedRoom(bot) {
    const start = feetOf(bot);
    const keyOf = c => `${c.x},${c.y},${c.z}`, seen = new Set([keyOf(start)]), queue = [start];
    let unknown = 0, lit = false;
    while (queue.length) {
        const cell = queue.shift();
        for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
            const next = { x: cell.x + dx, y: cell.y + dy, z: cell.z + dz }, key = keyOf(next);
            if (seen.has(key)) continue;
            seen.add(key);
            const block = worldQueries(bot).believedAt(bot, new Vec3(next.x, next.y, next.z)), kind = kindOf(block);
            if (isLamp(block)) lit = true;
            if (kind === 'unknown') { unknown++; continue; }
            if (DOOR.test(block.name)) { if (stands(block)) return false; continue; }
            if (kind !== 'open') continue;
            if (seen.size > ROOM * 3 || queue.length > ROOM) return false;
            queue.push(next);
        }
    }
    return unknown * 6 <= seen.size && (lit || seen.size <= NICHE * 4);
}
/** Whether a door or a trapdoor stands open. */
function stands(block) {
    const state = block.getProperties?.() ?? {};
    return [true, 'true', 1, '1'].includes(state.open ?? state.open_bit);
}
