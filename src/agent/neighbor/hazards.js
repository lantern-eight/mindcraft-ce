// SPDX-License-Identifier: CC0-1.0
// The rule for lava, fire and TNT: not near what is someone's.
//
// A bot that may not break a wall could still pour lava over it, set it alight or blow it up, and one that may
// not hit a player could pour lava at their feet. So the things that do that are kept at a distance from every
// block the protection rule covers (protect.js) and from every player and animal the bot leaves alone (mobs.js):
//   - a lava bucket: lava runs a few blocks and burns what it touches;
//   - flint and steel, a fire charge: fire spreads to what burns, so only builds that burn count (a portal's
//     obsidian frame, a stone wall, don't);
//   - TNT: a blast breaks most blocks some way off.
// Away from all of those, each is used as freely as ever: a portal lit in the open, lava for a cobblestone
// maker out in the field.
//
// The rule only ever forbids, and reads the world through what it is handed, which under fair play is what the
// bot sees and remembers: a build it hasn't seen holds nothing back. Where it is enforced is enforce.js.

const WOODS = 'oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry|bamboo|pale_oak';
const WOODEN = new RegExp(`^(stripped_)?(${WOODS})_`);
const BURNS = new Set(['bookshelf', 'chiseled_bookshelf', 'hay_block', 'tnt', 'scaffolding', 'lectern', 'composter',
    'beehive', 'bee_nest', 'target', 'dried_kelp_block', 'coal_block', 'vine', 'bamboo', 'bamboo_block', 'bamboo_mosaic']);
/** Does a block of this (Java) name catch fire? A little wide on purpose: a wooden door is counted. */
const burns = name => WOODEN.test(name) || BURNS.has(name) || name.endsWith('_wool') || name.endsWith('_carpet') || name.endsWith('_leaves');

// Each hazard: what it lets loose, how far from someone's things it must stay (in blocks, along each axis),
// what it would do to a build, and whether only builds that burn are at risk.
const HAZARDS = {
    lava_bucket: { what: 'lava', reach: 6, harm: 'would flood or burn it', burnsOnly: false },
    flint_and_steel: { what: 'fire', reach: 4, harm: 'could set it alight', burnsOnly: true },
    fire_charge: { what: 'fire', reach: 4, harm: 'could set it alight', burnsOnly: true },
    tnt: { what: 'TNT', reach: 8, harm: 'would blow it up', burnsOnly: false },
};

// Blocks a right-click works on by itself: it opens, toggles or uses the block, and the item in the hand is not
// used. So clicking a chest or a crafting table with TNT or a lava bucket in the hand puts nothing anywhere.
// By Java's names. A door or trapdoor of iron is not among them: it doesn't open by hand, so the click goes to
// the item.
const TAKES_CLICK = new Set(['chest', 'trapped_chest', 'ender_chest', 'barrel', 'shulker_box', 'hopper', 'dropper',
    'dispenser', 'furnace', 'blast_furnace', 'smoker', 'crafting_table', 'crafter', 'cartography_table',
    'smithing_table', 'fletching_table', 'stonecutter', 'loom', 'grindstone', 'anvil', 'chipped_anvil',
    'damaged_anvil', 'enchanting_table', 'brewing_stand', 'beacon', 'lectern', 'lever', 'note_block', 'repeater',
    'comparator', 'daylight_detector', 'bell']);
const TAKES_CLICK_ENDS = ['_shulker_box', '_bed', '_door', '_trapdoor', '_fence_gate', '_button'];

/** Does a right-click on this block (by its Java name) go to the block, using nothing in the hand? */
export const takesTheClick = name => typeof name === 'string' && !name.startsWith('iron_')
    && (TAKES_CLICK.has(name) || TAKES_CLICK_ENDS.some(end => name.endsWith(end)));

/** The hazard an item is, or null: `{what, reach, harm, burnsOnly}`. */
export const hazardOf = itemName => (typeof itemName === 'string' && Object.hasOwn(HAZARDS, itemName) ? HAZARDS[itemName] : null);

/**
 * @param {object} options
 * @param {(x: number, y: number, z: number) => ({name: string}|null)} options.blockAt - what the bot knows at a
 *   cell, or null when it knows nothing there
 * @param {((block: object) => object|null)|null} [options.refusalOf] - why the bot may not break this block
 *   (protect.js), or null when it may. Without it, no block holds a hazard back
 * @param {(name: string) => string} [options.javaName] - a block's name in Java's terms
 * @param {() => {who: string, position: {x: number, y: number, z: number}}[]} [options.others] - the players and
 *   animals near that the bot leaves alone
 * @returns {{refusal: (itemName: string, position: {x: number, y: number, z: number}) =>
 *   ({why: 'hazard', text: string, hint: string}|null), takesClick: (block: {name: string}) => boolean}}
 *   `refusal` says why the item may not be used at that spot, or null; `takesClick` whether a right-click on the
 *   block goes to the block and uses nothing in the hand
 */
export function createHazardRule({ blockAt, refusalOf = null, javaName = name => name, others = () => [] }) {
    return {
        takesClick: block => Boolean(block?.name) && takesTheClick(javaName(block.name)),
        refusal(itemName, position) {
            const hazard = hazardOf(itemName);
            if (!hazard || !position) return null;
            const { what, reach, harm, burnsOnly } = hazard;
            const x0 = Math.floor(position.x), y0 = Math.floor(position.y), z0 = Math.floor(position.z);
            const near = p => Math.abs(Math.floor(p.x) - x0) <= reach && Math.abs(Math.floor(p.y) - y0) <= reach && Math.abs(Math.floor(p.z) - z0) <= reach;

            const someone = others().find(other => other?.position && near(other.position));
            if (someone) return { why: 'hazard', text: `${what} this close to ${someone.who} puts them in danger`, hint: `Use it well away from players and their animals.` };
            if (!refusalOf) return null;

            // The nearest block at risk is the one named.
            let found = null;
            for (let dx = -reach; dx <= reach; dx++) for (let dy = -reach; dy <= reach; dy++) for (let dz = -reach; dz <= reach; dz++) {
                const distance = dx * dx + dy * dy + dz * dz;
                if (found && distance >= found.distance) continue;
                const x = x0 + dx, y = y0 + dy, z = z0 + dz;
                const block = blockAt(x, y, z);
                if (!block?.name || (burnsOnly && !burns(javaName(block.name)))) continue;
                if (refusalOf({ name: block.name, stateId: block.stateId, rememberedAt: block.rememberedAt, position: { x, y, z } }))
                    found = { distance, name: block.name, x, y, z };
            }
            if (!found) return null;
            return { why: 'hazard', text: `${what} this close to ${found.name} at ${found.x}, ${found.y}, ${found.z} ${harm}`,
                hint: `Use it at least ${reach + 1} blocks from anything built${burnsOnly ? ' that burns' : ''}.` };
        },
    };
}
