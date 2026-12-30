// SPDX-License-Identifier: CC0-1.0
// Writes blocks as the file WorldEdit and most other programs read: .schem, the Sponge schematic format, version 2.
// Pure: it gives the file's bytes.
import { gzipSync } from 'node:zlib';
import nbt from 'prismarine-nbt';

const compound = value => ({ type: 'compound', value });
const AIR = 'minecraft:air';
const spelled = ({ name, states }) => { const pairs = Object.entries(states ?? {}).map(pair => pair.join('=')).sort(); return `minecraft:${name}${pairs.length ? `[${pairs.join(',')}]` : ''}`; };

/** A number in as many bytes as it takes: seven bits in each, the low ones first, and the top bit says that another follows. */
function* bytesOf(number) {
    for (; number > 0x7f; number >>= 7) yield (number & 0x7f) - 0x80;
    yield number;
}

/**
 * @param {{x: number, y: number, z: number, name: string, states?: Object<string, string>}[]} blocks - counted from 0, with Java's
 *   names and states
 * @param {{version?: number, dataVersion?: number, about?: Object<string, string>}} [options] - version: 3 has everything a level
 *   further in. dataVersion: the game's own number for the version the names are of. about: what else is written down in it
 * @returns {Buffer}
 */
export function asSchem(blocks, { version = 2, dataVersion = 4000, about = {} } = {}) {
    const [width, height, length] = ['x', 'y', 'z'].map(axis => blocks.reduce((most, block) => Math.max(most, block[axis]), 0) + 1);
    const palette = new Map([[AIR, 0]]), numbers = new Array(width * height * length).fill(0);
    for (const block of blocks) {
        const text = spelled(block);
        if (!palette.has(text)) palette.set(text, palette.size);
        numbers[block.x + block.z * width + block.y * width * length] = palette.get(text);
    }
    const names = compound(Object.fromEntries([...palette].map(([text, number]) => [text, nbt.int(number)])));
    const data = nbt.byteArray(numbers.flatMap(number => [...bytesOf(number)]));
    const sides = { Version: nbt.int(version), DataVersion: nbt.int(dataVersion), Width: nbt.short(width), Height: nbt.short(height), Length: nbt.short(length),
        ...(Object.keys(about).length && { Metadata: compound(Object.fromEntries(Object.entries(about).map(([key, value]) => [key, nbt.string(String(value))]))) }) };
    const [name, root] = version === 3 ? ['', { Schematic: compound({ ...sides, Blocks: compound({ Palette: names, Data: data }) }) }]
        : ['Schematic', { ...sides, PaletteMax: nbt.int(palette.size), Palette: names, BlockData: data }];
    return gzipSync(nbt.writeUncompressed({ name, ...compound(root) }, 'big'));
}
