// SPDX-License-Identifier: CC0-1.0
// A Bedrock block state's properties under the names a builder knows them by: Java's.
//
// The building tools show a block's state to the model and take the state it asks for, in Java's words: a stair
// has a `facing` and a `half`. Bedrock keeps the same things under other names and often as numbers: a stair's
// `weirdo_direction` 3 is facing north, and `upside_down_bit` 1 is the top half. This is the table between the
// two, for the properties building is about. A property with no entry here keeps Bedrock's name and value, so
// nothing is hidden and nothing is guessed.

const FLAG = { 0: 'false', 1: 'true' };
const SIDES = ['down', 'up', 'north', 'south', 'west', 'east'];
const same = value => value;

// Bedrock's property -> [Java's name, Bedrock's value -> Java's]. A function as the name picks it by the block.
const TABLE = {
    weirdo_direction: ['facing', { 0: 'east', 1: 'west', 2: 'south', 3: 'north' }],
    // Upside down is a stair's or a trapdoor's top half; a door's halves are upper and lower.
    upside_down_bit: ['half', { 0: 'bottom', 1: 'top' }],
    upper_block_bit: ['half', { 0: 'lower', 1: 'upper' }],
    open_bit: ['open', FLAG],
    door_hinge_bit: ['hinge', { 0: 'left', 1: 'right' }],
    pillar_axis: ['axis', same],
    'minecraft:vertical_half': ['type', same],
    'minecraft:facing_direction': ['facing', same],
    facing_direction: ['facing', Object.fromEntries(SIDES.map((side, i) => [i, side]))],
    head_piece_bit: ['part', { 0: 'foot', 1: 'head' }],
    // A bed's way, the way its head lies from its foot. Other blocks' `direction` is not turned the same way.
    direction: [block => (block === 'bed' || block.endsWith('_bed') ? 'facing' : null), { 0: 'south', 1: 'west', 2: 'north', 3: 'east' }],
    persistent_bit: ['persistent', FLAG],
    powered_bit: ['powered', FLAG],
    lit: ['lit', FLAG],
};
// A door's `minecraft:cardinal_direction` is not turned the way Java's `facing` is, so a door keeps Bedrock's name.
const CARDINAL = 'minecraft:cardinal_direction';

const text = value => (typeof value === 'boolean' ? (value ? '1' : '0') : String(value));

/**
 * One Bedrock property as Java has it: its name and value there, or Bedrock's own when the table has none.
 * @param {string} block - the block's name
 * @param {string} key - Bedrock's property name
 * @param {*} value - its value, as the game data or the block gives it
 * @returns {[string, string]}
 */
export function javaProp(block, key, value) {
    const raw = text(value);
    if (key === CARDINAL) return block.endsWith('_door') ? [key, raw] : ['facing', raw];
    const entry = TABLE[key];
    if (!entry) return [key, raw];
    const [named, values] = entry;
    const name = typeof named === 'function' ? named(block) : named;
    if (!name) return [key, raw];
    const translated = typeof values === 'function' ? values(raw) : values[raw];
    return translated === undefined ? [key, raw] : [name, translated];
}

/**
 * A Bedrock state's properties under Java's names, every value a string.
 * @param {string} block - the block's name
 * @param {object} props - its properties under Bedrock's names
 * @returns {object}
 */
export function javaProps(block, props) {
    return Object.fromEntries(Object.entries(props ?? {}).map(([key, value]) => javaProp(block, key, value)));
}
