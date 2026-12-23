// SPDX-License-Identifier: CC0-1.0
// Why collecting took nothing, when a block of the kind asked for is right there.
//
// Mindcraft's collecting (mining.js) picks its blocks from those the pathfinder's `safeToBreak` lets through.
// That leaves out a chest, a block with water or lava beside it, one with sand or a creature on top, and, for
// a guarded bot, every block the good-neighbor rule protects: other players' builds and what the bot itself
// built to keep. With every block of the kind left out, the job answered "No reachable crafting_table found
// nearby", of a crafting table the bot had set down a moment before and was looking at. A model told that
// goes looking for one: it scans, asks for help, tries again. One bot, wanting its own table back, ended up
// setting down the chest it had been asked to keep.
//
// So when collecting has no block to take, it asks here whether one was left alone, and says which and why,
// in the words a refused dig uses: those name who can let the bot break it.
import { ask } from '../framework/index.js';
import { PROTECTOR } from '../neighbor/points.js';

const BESIDE = [[0, 1, 0], [-1, 0, 0], [1, 0, 0], [0, 0, -1], [0, 0, 1]];

/**
 * What to say of a block collecting passed over, or null when there is none.
 * @param {object} bot - the mineflayer bot
 * @param {object|null|undefined} block - a block of the kind asked for that may not be broken
 * @param {object} [movements] - the pathfinder Movements collecting asked, for the reasons that are its own
 * @returns {string|null}
 */
export function leftAloneNote(bot, block, movements = null) {
    if (!block?.position) return null;
    const refused = ask(bot, PROTECTOR)?.words(block);
    if (refused) return `The ${block.name} found may not be broken. ${refused}`;
    const p = block.position;
    const where = `${Math.floor(p.x)}, ${Math.floor(p.y)}, ${Math.floor(p.z)}`;
    const why = movements?.blocksCantBreak?.has(block.type) ? `collecting does not break ${block.name}`
        : BESIDE.some(([x, y, z]) => movements?.getBlock?.(p, x, y, z)?.liquid) ? 'water or lava beside it would flow in'
        : 'something on top of it would fall';
    return `The ${block.name} found at ${where} is left alone by collecting: ${why}. To break that one block, use !breakBlockAt.`;
}
