// SPDX-License-Identifier: CC0-1.0
// The folder with the buildings a person saved for their bots to build from. It is read anew each time it is asked, so a
// file put there while a bot runs can be used at once.
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { MAX_CELLS, MAX_SIDE, cellsOf, readParts } from './plan.js';
import { sizeOf } from './schematic.js';
import { readSchematic } from './schematic_file.js';

const KINDS = /\.(schem|schematic|nbt|litematic|txt)$/i;
const MOST_BYTES = 8 * 1024 * 1024;
const ORIGIN = { x: 0, y: 0, z: 0 };
/** Names as they are compared: a model may write "Medium House" for medium_house.nbt. */
const plain = name => String(name ?? '').trim().toLowerCase().replace(KINDS, '').replace(/[\s_-]+/g, ' ');

/** The blocks of a building written down as a plan's parts, in a .txt file. */
function readWritten(text) {
    const { parts, error } = readParts(text.split('\n').filter(line => !/^\s*(#|\/\/)/.test(line)).join('\n'));
    if (error) return { error };
    const { cells, error: tooLarge } = cellsOf(parts, ORIGIN);
    if (tooLarge) return { error: tooLarge };
    const blocks = cells.filter(({ name }) => name !== 'air'), low = axis => Math.min(...blocks.map(cell => cell[axis]));
    if (!blocks.length) return { error: 'There are no blocks in it.' };
    const [x0, y0, z0] = ['x', 'y', 'z'].map(low);
    return { blocks: blocks.map(({ x, y, z, name, states }) => ({ x: x - x0, y: y - y0, z: z - z0, name, states })) };
}

/**
 * @param {string} folder
 * @returns {{folder: string, names: () => Promise<string[]>, read: (name: string) => Promise<{blocks?: object[], error?: string, known?: string[]}>}}
 */
export function openShelf(folder) {
    const files = async () => (await readdir(folder).catch(() => [])).filter(file => KINDS.test(file) && !file.startsWith('.')).sort();
    const nameOf = file => file.replace(KINDS, '');
    return {
        folder,
        names: async () => (await files()).map(nameOf),
        async read(name) {
            const all = await files(), file = all.find(each => plain(each) === plain(name));
            if (!file) return { error: `There is no schematic "${name}".`, known: all.map(nameOf) };
            try {
                const whole = path.join(folder, file);
                if ((await stat(whole)).size > MOST_BYTES) return { error: `"${nameOf(file)}" is far too large.` };
                const read = /\.txt$/i.test(file) ? readWritten(await readFile(whole, 'utf8')) : await readSchematic(await readFile(whole));
                if (read.error) return { error: `Can't read the schematic "${nameOf(file)}". ${read.error}` };
                const { x, y, z } = sizeOf(read.blocks);
                return Math.max(x, y, z) > MAX_SIDE || read.blocks.length > MAX_CELLS
                    ? { error: `The schematic "${nameOf(file)}" is too large: ${x} x ${z} and ${y} high, ${read.blocks.length} blocks. At most ${MAX_SIDE} each way and ${MAX_CELLS} blocks can be built from a plan.` } : read;
            } catch (error) {
                return { error: `Can't read the schematic "${nameOf(file)}": ${error.message}` };
            }
        },
    };
}
