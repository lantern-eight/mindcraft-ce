// SPDX-License-Identifier: CC0-1.0
// Why collecting took nothing, when a block of the kind asked for is right there.
//
// Mindcraft's collecting (mining.js) picks its blocks from those the pathfinder's `safeToBreak` lets through.
// That leaves out a chest, a block with water or lava beside it, one with sand or a creature on top, and, for
// a guarded bot, every block the good-neighbor rule protects: other players' builds and what the bot itself
// built to keep. "None found nearby" would be untrue of a block the bot is looking at, and would send a model
// off to search for another.
//
// So when collecting has no block to take, it asks here whether one was left alone, and says which and why,
// in the words a refused dig uses: those name who can let the bot break it. Of a kind the world has more of
// (logs, stone, sugar cane) it also says that no other was found, in the words of a search that came back
// empty: the way on is then to look for one elsewhere, and fair play's hint to explore goes by those words
// (fairplay/commands.js). Of a thing someone made, a crafting table say, there is no other to go looking for.
import { javaNameOf } from '../../utils/mcdata.js';
import { ask } from '../framework/index.js';
import { PROTECTOR } from '../neighbor/points.js';
import { isCanopy, isNaturalTerrain, isTrunk } from '../neighbor/natural.js';

const BESIDE = [[0, 1, 0], [-1, 0, 0], [1, 0, 0], [0, 0, -1], [0, 0, 1]];

// What grows or lies about in the wild though the good-neighbor rule takes any one of them for someone's: what
// players farm, and what generated structures are built of.
const WILD = new Set(['sugar_cane', 'bamboo', 'cactus', 'pumpkin', 'melon', 'sweet_berry_bush', 'kelp', 'kelp_plant', 'cocoa',
    'bee_nest', 'wheat', 'carrots', 'potatoes', 'beetroots', 'nether_wart', 'cobblestone', 'mossy_cobblestone', 'obsidian', 'sponge']);
const foundInTheWild = name => isNaturalTerrain(name) || isTrunk(name) || isCanopy(name) || WILD.has(name);

/**
 * What to say of a block collecting passed over, or null when there is none.
 * @param {object} bot - the mineflayer bot
 * @param {object|null|undefined} block - a block of the kind asked for that may not be broken
 * @param {object} [movements] - the pathfinder Movements collecting asked, for the reasons that are its own
 * @returns {string|null}
 */
export function leftAloneNote(bot, block, movements = null) {
    if (!block?.position) return null;
    const name = javaNameOf(block.name);
    // A liquid is taken up with a bucket, never dug, so nothing here is a reason not to take it.
    if (name === 'water' || name === 'lava') return null;
    const others = foundInTheWild(name) ? ` No other ${block.name} free to take was found nearby.` : '';
    const refused = ask(bot, PROTECTOR)?.words(block);
    if (refused) return `The ${block.name} found may not be broken. ${refused}${others}`;
    const p = block.position;
    const where = `${Math.floor(p.x)}, ${Math.floor(p.y)}, ${Math.floor(p.z)}`;
    const why = movements?.blocksCantBreak?.has(block.type) ? `collecting does not break ${block.name}`
        : BESIDE.some(([x, y, z]) => movements?.getBlock?.(p, x, y, z)?.liquid) ? 'water or lava beside it would flow in'
        : 'something on top of it would fall';
    return `The ${block.name} found at ${where} is left alone by collecting: ${why}. To break that one block, use !breakBlockAt.${others}`;
}
