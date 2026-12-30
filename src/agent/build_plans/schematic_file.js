// SPDX-License-Identifier: CC0-1.0
// Reads a building someone saved in Minecraft: the blocks of a schematic file, whichever program wrote it.
//
//   readSchematic(buffer)   the blocks that are in it, or what is wrong with it
//
// Three kinds are read, told apart by what is in them, not by the file's name:
//
//   .schem      WorldEdit and others: the Sponge schematic format, versions 1 to 3
//   .nbt        the game's own structure block, so no mod is needed to make one
//   .litematic  Litematica
//
// All are Java Edition's, and so are the names in them. Pure: it is given the file's bytes, and knows no game.
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import nbt from 'prismarine-nbt';

const MOST_BYTES = 64 * 1024 * 1024;  // unpacked: a small file can hold a very large one
const MOST_SPOTS = 8 * 1024 * 1024;   // of a box, its air included
const unzip = promisify(gunzip);

const NOTHING = /^(minecraft:)?((cave_|void_)?air|structure_void)$/;
const isZipped = buffer => buffer[0] === 0x1f && buffer[1] === 0x8b;

/** A block as the palettes of .nbt and .litematic have it. Minecraft 26.4 writes its keys another way than all before it. */
const blockOf = ({ Name, Properties, id = Name, properties = Properties }) => ({ name: id, states: { ...properties } });
/** The same as WorldEdit writes it: `minecraft:oak_stairs[facing=north,half=top]`. */
function blockIn(written) {
    const [, name, states] = /^([^[\]]+)(?:\[(.*)\])?$/.exec(written) ?? [];
    return { name, states: Object.fromEntries((states ?? '').split(',').filter(Boolean).map(pair => pair.split('='))) };
}

const fits = (...sides) => sides.every(side => Number.isInteger(side) && side > 0) && sides.reduce((all, side) => all * side, 1) <= MOST_SPOTS;
const TOO_LARGE = 'It is far too large.';

/** The Sponge format: a palette by name, and a number for every spot, x first, then z, then y. */
function readSponge(root) {
    const palette = root.Blocks?.Palette ?? root.Palette, data = root.Blocks?.Data ?? root.BlockData;
    const [width, height, length] = [root.Width, root.Height, root.Length].map(side => side & 0xffff);
    if (!palette || !data) return { error: 'There are no blocks in it.' };
    if (!fits(width, height, length)) return { error: TOO_LARGE };
    const kinds = [];
    for (const [written, number] of Object.entries(palette)) kinds[number] = blockIn(written);
    const blocks = [];
    let at = 0;
    for (let i = 0; i < width * height * length; i++) {
        // Seven bits a byte, the low ones first, and the top bit says that another byte follows.
        let number = 0, shift = 0, byte;
        do { byte = data[at++]; number |= (byte & 0x7f) << shift; shift += 7; } while (byte & 0x80 && shift < 35);
        if (byte === undefined) return { error: 'It ends too early.' };
        blocks.push({ x: i % width, z: Math.floor(i / width) % length, y: Math.floor(i / (width * length)), ...kinds[number] });
    }
    return { blocks };
}

/** The structure block's: a list of the blocks with where each is. One with several palettes is a ruin the game varies. */
function readStructure(root) {
    const kinds = (root.palette ?? root.palettes[0]).map(blockOf);
    return { blocks: root.blocks.map(({ state, pos: [x, y, z] }) => ({ x, y, z, ...kinds[state] })) };
}

/** Litematica's: one or more boxes, each with its palette and its numbers packed as tightly as they go, over the longs' edges. */
function readLitematic(root) {
    const blocks = [];
    for (const { Position: from, Size: size, BlockStatePalette: palette, BlockStates: longs } of Object.values(root.Regions)) {
        const [width, height, length] = ['x', 'y', 'z'].map(axis => Math.abs(size[axis]));
        if (!fits(width, height, length)) return { error: TOO_LARGE };
        // A side may count backwards from the box's corner.
        const low = Object.fromEntries(['x', 'y', 'z'].map(axis => [axis, size[axis] < 0 ? from[axis] + size[axis] + 1 : from[axis]]));
        const kinds = palette.map(blockOf), bits = Math.max(2, Math.ceil(Math.log2(palette.length)));
        const words = longs.flatMap(([high, bottom]) => [bottom >>> 0, high >>> 0]);
        for (let i = 0; i < width * height * length; i++) {
            let number = 0;
            for (let bit = 0; bit < bits; bit++) {
                const at = i * bits + bit;
                if (words[at >> 5] === undefined) return { error: 'It ends too early.' };
                number |= ((words[at >> 5] >>> (at & 31)) & 1) << bit;
            }
            blocks.push({ x: low.x + i % width, z: low.z + Math.floor(i / width) % length, y: low.y + Math.floor(i / (width * length)), ...kinds[number] });
        }
    }
    return { blocks };
}

/**
 * The blocks of a schematic file, without its air, counted from its lowest corner.
 * @param {Buffer} buffer - the file
 * @returns {Promise<{blocks?: {x: number, y: number, z: number, name: string, states: Object<string, string>}[], software?: string, error?: string}>}
 *   names and states as Java has them, the names without `minecraft:`. software: what the file says it was written with
 */
export async function readSchematic(buffer) {
    let root;
    try {
        root = nbt.simplify(nbt.parseUncompressed(isZipped(buffer) ? await unzip(buffer, { maxOutputLength: MOST_BYTES }) : buffer, 'big'));
    } catch (error) {
        return { error: error.code === 'ERR_BUFFER_TOO_LARGE' ? TOO_LARGE : 'It is no schematic file, or it is damaged.' };
    }
    root = root.Schematic ?? root; // Sponge's version 3 has it one level down
    const read = root.Regions ? readLitematic
        : Array.isArray(root.blocks) && (root.palette || root.palettes) ? readStructure
            : root.Width && (root.Palette || root.Blocks?.Palette) ? readSponge : null;
    if (!read) return { error: root.Materials || Array.isArray(root.Blocks) ? 'It is in the format from before Minecraft 1.13. Load it in WorldEdit and save it again as .schem.' : 'It is no schematic file.' };
    const { blocks: all, error } = read(root);
    if (error) return { error };
    const blocks = all.filter(({ name }) => name && !NOTHING.test(name));
    if (!blocks.length) return { error: 'There are no blocks in it.' };
    const low = blocks.reduce((least, { x, y, z }) => ({ x: Math.min(least.x, x), y: Math.min(least.y, y), z: Math.min(least.z, z) }), { x: Infinity, y: Infinity, z: Infinity });
    return { blocks: blocks.map(({ x, y, z, name, states }) => ({ x: x - low.x, y: y - low.y, z: z - low.z, name: name.replace(/^minecraft:/, ''), states })), ...(root.Metadata?.Software && { software: String(root.Metadata.Software) }) };
}
