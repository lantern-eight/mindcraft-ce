// SPDX-License-Identifier: CC0-1.0
// A saved building as a plan: the blocks of a schematic, turned the way it is to stand and written as a plan's parts.
//
//   tidy(blocks, options)     the blocks a bot can place, and what is left out
//   frontOf(blocks)           the side its front door is on
//   turned(blocks, quarters)  the building turned round, clockwise from above
//   asParts(blocks)           the parts of a plan that builds it
//
// A saved building says more than placing takes: how a fence joins its neighbors, a door's hinge, whether a lamp is lit.
// That comes by itself, or can't be had by hand, so only the states a click decides are kept (turned_blocks.js). Pure.
import { placedStates, unsettable } from '../library/turned_blocks.js';
import { keyOf } from './plan.js';

const ROUND = ['north', 'east', 'south', 'west'];
const STEPS = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };

// What the game has since called otherwise, or did before.
const RENAMED = { grass: 'short_grass', grass_path: 'dirt_path', sign: 'oak_sign', wall_sign: 'oak_wall_sign', chain: 'iron_chain', iron_chain: 'chain' };
// What a player has no item for, but can place something for that is it or becomes it.
const PLACED_AS = [
    [/^(grass_block|dirt_path|farmland|podzol|mycelium)$/, () => 'dirt'],
    [/^potted_.*$/, () => 'flower_pot'],
    [/^(water|lava|powder_snow)_cauldron$/, () => 'cauldron'],
    [/^.*candle_cake$/, () => 'cake'],
    [/^infested_(.*)$/, (_, name) => name],
];
// The other half of what is placed as one, and what grew there by itself.
const COMES_ALONG = ({ name, states }) => states.half === 'upper' || (/(^|_)bed$/.test(name) && states.part === 'head') || /^(short_grass|tall_grass|fern|large_fern|snow|vine|piston_head|moving_piston)$/.test(name);
const NOT_A_PLAYERS = /^(water|lava|bubble_column|fire|soul_fire|bedrock|barrier|light|jigsaw|structure_block|spawner|trial_spawner|vault|end_portal_frame|reinforced_deepslate)$|command_block$/;

/** The full block two slabs make: oak_slab is oak_planks, stone_brick_slab stone_bricks. */
const fullOf = (name, has) => { const base = name.replace(/_slab$/, ''); return [`${base}_planks`, `${base}s`, `${base}_block`, base].find(has) ?? name; };

/** A swap of materials as it is asked for: "oak=spruce, cobblestone=stone_bricks". Null can't be read. */
export function readSwaps(text) {
    const pairs = String(text ?? '').split(/[,;]+/).map(pair => pair.trim().toLowerCase()).filter(Boolean).map(pair => pair.split(/\s*(?:=|->|\bto\b)\s*/));
    return pairs.every(pair => pair.length === 2 && pair.every(name => /^[a-z0-9_]+$/.test(name))) ? pairs : null;
}
/** A block's name with the material swapped: a whole name, or the wood or stone it begins with. */
function swapped(name, swaps, has) {
    for (const [from, to] of swaps) {
        if (name === from) return to;
        const other = name.replace(new RegExp(`^(stripped_)?${from}_`), `$1${to}_`);
        if (other !== name && has(other)) return other;
    }
    return name;
}

/**
 * The blocks of a schematic that a bot can place by hand, each with the states that say how it is placed.
 * @param {object[]} blocks - from readSchematic
 * @param {{has: (name: string) => boolean, swaps?: string[][]}} options - has: whether the game has a block of that name, with an item to place it
 * @returns {{blocks: object[], leftOut: Object<string, number>}} leftOut: what can't be placed, and how many of each
 */
export function tidy(blocks, { has, swaps = [] }) {
    const leftOut = {}, kept = [];
    for (const block of blocks) {
        if (COMES_ALONG(block)) continue;
        let name = PLACED_AS.reduce((now, [names, as]) => now.replace(names, as), block.name);
        if (!has(name) && has(RENAMED[name] ?? '')) name = RENAMED[name];
        name = swapped(name, swaps, has);
        const isDouble = /_slab$/.test(name) && block.states.type === 'double';
        if (isDouble) name = fullOf(name, has);
        if (!has(name) || NOT_A_PLAYERS.test(name)) { leftOut[name] = (leftOut[name] ?? 0) + 1; continue; }
        const states = Object.fromEntries(isDouble ? [] : Object.entries(placedStates(name, block.states)).filter(([key, value]) => !unsettable(name, { [key]: value }).length));
        kept.push({ x: block.x, y: block.y, z: block.z, name, states });
    }
    return { blocks: kept, leftOut };
}

const widthOf = (blocks, axis) => blocks.reduce((most, block) => Math.max(most, block[axis]), 0) + 1;
/** How large it is. */
export const sizeOf = blocks => ({ x: widthOf(blocks, 'x'), y: widthOf(blocks, 'y'), z: widthOf(blocks, 'z') });

/** The front door and the way out of it: of the lowest doors the one nearest to an outer side, or null when there is none. */
function doorOf(blocks) {
    const doors = blocks.filter(({ name }) => /_door$/.test(name)), lowest = Math.min(...doors.map(({ y }) => y)), size = sizeOf(blocks);
    let best = null;
    for (const door of doors.filter(({ y }) => y === lowest)) {
        const out = { west: door.x, east: size.x - 1 - door.x, north: door.z, south: size.z - 1 - door.z }, facing = door.states.facing;
        // It is in a wall across the way it faces. Placed from outside it faces in, so that way out comes first.
        const ways = facing === 'east' || facing === 'west' ? ['east', 'west'] : ['south', 'north'];
        if (ways[0] === facing) ways.reverse();
        for (const way of ways) if (!best || out[way] < best.steps) best = { door, way, steps: out[way] };
    }
    return best;
}
/** The side the front door is on, or null for a building without one. */
export const frontOf = blocks => doorOf(blocks)?.way ?? null;

/** The building turned by quarters, clockwise seen from above. */
export function turned(blocks, quarters) {
    let now = blocks;
    for (let i = 0; i < ((quarters % 4) + 4) % 4; i++) {
        const { z: length } = sizeOf(now);
        now = now.map(({ x, y, z, name, states }) => ({ x: length - 1 - z, y, z: x, name, states: {
            ...states,
            ...(ROUND.includes(states.facing) && { facing: ROUND[(ROUND.indexOf(states.facing) + 1) % 4] }),
            ...(['x', 'z'].includes(states.axis) && { axis: states.axis === 'x' ? 'z' : 'x' }),
        } }));
    }
    return now;
}
/** How many quarters bring one side to where another is. */
export const quartersTo = (from, to) => (ROUND.indexOf(to) - ROUND.indexOf(from) + 4) % 4;

/**
 * The blocks as the parts of a plan, each run of the same block one box. The spot before the front door is opened, or in a
 * hillside nobody would get in.
 * @returns {string}
 */
export function asParts(blocks) {
    const written = ({ name, states }) => { const pairs = Object.entries(states).map(pair => pair.join('=')); return pairs.length ? `${name}[${pairs.join(',')}]` : name; };
    const left = new Map(blocks.map(block => [keyOf(block), { ...block, text: written(block) }]));
    const isRow = (text, from, to) => {
        for (let x = from.x; x <= to.x; x++) for (let y = from.y; y <= to.y; y++) for (let z = from.z; z <= to.z; z++) if (left.get(keyOf({ x, y, z }))?.text !== text) return false;
        return true;
    };
    const parts = [], entrance = doorOf(blocks);
    if (entrance) {
        const { door, way } = entrance, [dx, dz] = STEPS[way], x = door.x + dx, z = door.z + dz;
        parts.push(...[0, 1].filter(up => !left.has(keyOf({ x, y: door.y + up, z }))).map(up => `air ${x} ${door.y + up} ${z}`));
    }
    for (const block of [...left.values()].sort((a, b) => a.y - b.y || a.z - b.z || a.x - b.x)) {
        if (!left.has(keyOf(block))) continue;
        const to = { x: block.x, y: block.y, z: block.z };
        for (const axis of ['x', 'z', 'y']) while (isRow(block.text, { ...block, [axis]: to[axis] + 1 }, { ...to, [axis]: to[axis] + 1 })) to[axis]++;
        for (let x = block.x; x <= to.x; x++) for (let y = block.y; y <= to.y; y++) for (let z = block.z; z <= to.z; z++) left.delete(keyOf({ x, y, z }));
        const box = [block.x, block.y, block.z].join(' '), end = [to.x, to.y, to.z].join(' ');
        parts.push(`${block.text} ${box}${box === end ? '' : ` to ${end}`}`);
    }
    return parts.join('; ');
}
