// SPDX-License-Identifier: CC0-1.0
// Writes blocks as the schematic files other programs make, for the tests of the reader. Each takes blocks as
// `{ x, y, z, name, states }`, counted from 0, and gives the file's bytes.
import { gzipSync } from 'node:zlib';
import nbt from 'prismarine-nbt';

const list = (type, value) => ({ type: 'list', value: { type, value } });
const compound = value => ({ type: 'compound', value });
const AIR = { name: 'air', states: {} };
const spelled = ({ name, states }) => { const pairs = Object.entries(states).map(pair => pair.join('=')); return `minecraft:${name}${pairs.length ? `[${pairs.join(',')}]` : ''}`; };
const sizeOf = blocks => ['x', 'y', 'z'].map(axis => Math.max(...blocks.map(block => block[axis])) + 1);
const asEntry = ({ name, states }, keys = ['Name', 'Properties']) => ({ [keys[0]]: nbt.string(`minecraft:${name}`), ...(Object.keys(states).length && { [keys[1]]: compound(Object.fromEntries(Object.entries(states).map(([key, value]) => [key, nbt.string(value)]))) }) });
const packed = (value, name = '') => gzipSync(nbt.writeUncompressed({ name, ...compound(value) }, 'big'));

/** Every spot of the box in the files' order (x, then z, then y), as numbers into a palette, whose first is air. */
function numbered(blocks) {
    const [width, height, length] = sizeOf(blocks), palette = [AIR], known = new Map([[spelled(AIR), 0]]);
    const numbers = new Array(width * height * length).fill(0);
    for (const block of blocks) {
        const text = spelled(block);
        if (!known.has(text)) { known.set(text, palette.length); palette.push(block); }
        numbers[block.x + block.z * width + block.y * width * length] = known.get(text);
    }
    return { width, height, length, palette, numbers };
}

/** WorldEdit's .schem. `version`: 2, or 3 with everything a level further in. */
export function asSchem(blocks, version = 3) {
    const { width, height, length, palette, numbers } = numbered(blocks);
    const data = nbt.byteArray(numbers.flatMap(number => { const bytes = []; do { bytes.push((number & 0x7f) | (number > 0x7f ? 0x80 : 0)); number >>= 7; } while (number); return bytes; }).map(byte => (byte << 24) >> 24));
    const names = compound(Object.fromEntries(palette.map((block, number) => [spelled(block), nbt.int(number)])));
    const sides = { Version: nbt.int(version), DataVersion: nbt.int(4000), Width: nbt.short(width), Height: nbt.short(height), Length: nbt.short(length) };
    return version === 3 ? packed({ Schematic: compound({ ...sides, Blocks: compound({ Palette: names, Data: data }) }) })
        : packed({ ...sides, PaletteMax: nbt.int(palette.length), Palette: names, BlockData: data }, 'Schematic');
}

/** The structure block's .nbt, air and all. `keys`: what a palette's entry calls the block and its states, which 26.4 changed. */
export function asStructure(blocks, keys) {
    const { width, height, length, palette, numbers } = numbered(blocks);
    return packed({
        DataVersion: nbt.int(4000), size: list('int', [width, height, length]), entities: list('end', []), palette: list('compound', palette.map(block => asEntry(block, keys))),
        blocks: list('compound', numbers.map((number, i) => ({ state: nbt.int(number), pos: list('int', [i % width, Math.floor(i / (width * length)), Math.floor(i / width) % length]) }))),
    });
}

/** Litematica's .litematic, in one box. `backwards`: its sides count down from the far corner. */
export function asLitematic(blocks, { backwards = false } = {}) {
    const { width, height, length, palette, numbers } = numbered(blocks), bits = Math.max(2, Math.ceil(Math.log2(palette.length)));
    let all = 0n;
    numbers.forEach((number, i) => { all |= BigInt(number) << BigInt(i * bits); });
    const longs = Array.from({ length: Math.ceil(numbers.length * bits / 64) }, (_, i) => { const long = all >> BigInt(64 * i); return [Number(BigInt.asIntN(32, long >> 32n)), Number(BigInt.asIntN(32, long))]; });
    const xyz = (x, y, z) => compound({ x: nbt.int(x), y: nbt.int(y), z: nbt.int(z) });
    return packed({
        Version: nbt.int(7), MinecraftDataVersion: nbt.int(4000), Metadata: compound({ Name: nbt.string('test') }),
        Regions: compound({ main: compound({
            Position: backwards ? xyz(width - 1, height - 1, length - 1) : xyz(0, 0, 0), Size: backwards ? xyz(-width, -height, -length) : xyz(width, height, length),
            BlockStatePalette: list('compound', palette.map(block => asEntry(block))), BlockStates: { type: 'longArray', value: longs },
        }) }),
    });
}
