// SPDX-License-Identifier: CC0-1.0
// The kinds of thing a player would remark on as they come into view, and what is said of each (sights.js). To have the bot
// tell of another, add a line.
//
// A line is `{ of, gap, rarity, words, name, wait, most, framed }`:
//   of      the blocks: names, a pattern or a test, of the Java name with no `deepslate_` before it
//   gap     how many blocks may lie between two parts of one sight: a vein, a lake, a village is told of once
//   rarity  how much a player would make of it, 1 to 10: where there is too much to tell, the rarest go first. A number, or
//           `names => number` of what was seen
//   words   `(blocks, places, nearest) => text`, what it is called; without it, the names of its blocks and how many
//   name    what to ask !recall for, where that is not the name of its block
//   wait    ms from the last of it seen until it is told, for what comes into view bit by bit
//   most    ms from the first of it seen until it is told, more of it in view or not: `wait`, when left out
//   framed  it stands in a frame, and in a frame of the bot's own blocks it is the bot's own
import { kindOf, startsPlace } from './kinds.js';

/** The same line for each of these names, which are told apart. */
const each = (names, line) => names.map(name => ({ of: [name], ...line }));
const several = (one, many) => (_blocks, places) => (places > 1 ? `${places} ${many}` : one);

const LAKE = 8; // blocks of lava seen together: a lake, not a trickle

/** What someone lives by, or did: chests, beds, doors, workplaces. Where people live it is a VILLAGE (villages.js). */
export const SITE = { of: name => startsPlace(kindOf(name)), gap: 24, wait: 8000, most: 40_000,
    rarity: names => (names.some(name => /chest$|barrel$|shulker_box$/.test(name)) ? 7 : names.some(name => /(^|_)bed$/.test(name)) ? 6 : 4) };
export const VILLAGE = { rarity: 8, name: 'village', words: several('a village', 'villages') };
/** A way into the rock (cave_openings.js). */
export const CAVE = { rarity: 6, name: 'cave', wait: 0, words: (_blocks, places, { down }) => (places > 1 ? `${places} cave openings` : `a cave opening${down ? ', going down,' : ''}`) };

/** What is told by the blocks it is made of. A block is of the first kind that has it. */
export const SIGHT_KINDS = [
    SITE,
    // Ore
    ...each(['ancient_debris', 'diamond_ore', 'emerald_ore'], { gap: 8, rarity: 9 }),
    ...each(['gold_ore', 'lapis_ore', 'redstone_ore'], { gap: 16, rarity: 5 }),
    ...each(['iron_ore'], { gap: 16, rarity: 4 }),
    ...each(['coal_ore', 'copper_ore', 'nether_quartz_ore', 'nether_gold_ore'], { gap: 32, rarity: 2 }),
    { of: ['gilded_blackstone'], gap: 24, rarity: 6 },
    // What a world is known for
    { of: ['spawner'], gap: 4, rarity: 9, words: several('a monster spawner', 'monster spawners') },
    ...each(['trial_spawner', 'vault'], { gap: 24, rarity: 8 }),
    { of: ['nether_portal'], gap: 4, rarity: 9, framed: true, words: several('a nether portal', 'nether portals') },
    { of: ['end_portal', 'end_portal_frame'], gap: 8, rarity: 10, name: 'portal', words: several('an end portal', 'end portals') },
    ...each(['end_gateway', 'dragon_egg'], { gap: 8, rarity: 10 }),
    { of: ['crying_obsidian'], gap: 16, rarity: 6 },
    { of: ['obsidian'], gap: 16, rarity: 4 },
    { of: ['lava'], gap: 24, rarity: 4, words: (blocks, places) => (places > 1 ? `lava in ${places} places` : blocks < LAKE ? 'lava' : `a lava lake, ${blocks} blocks of it seen,`) },
    { of: /amethyst/, gap: 16, rarity: 6 },
    { of: ['sculk_shrieker'], gap: 24, rarity: 8 },
    { of: ['sculk'], gap: 24, rarity: 5 },
    { of: ['suspicious_sand', 'suspicious_gravel'], gap: 16, rarity: 7 },
    { of: /(^|_)rail$/, gap: 32, rarity: 5 },
    { of: ['nether_bricks'], gap: 48, rarity: 6 },
    { of: /^purpur/, gap: 48, rarity: 7 },
    { of: /^(dark_)?prismarine(_bricks)?$/, gap: 48, rarity: 7 },
    // What grows, or hangs there
    { of: ['bee_nest', 'beehive'], gap: 16, rarity: 4 },
    ...each(['pumpkin', 'melon'], { gap: 24, rarity: 4 }),
    { of: ['sugar_cane'], gap: 32, rarity: 3 },
    { of: ['cobweb'], gap: 24, rarity: 3 },
];
