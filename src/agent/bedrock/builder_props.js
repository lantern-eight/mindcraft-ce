// SPDX-License-Identifier: CC0-1.0
// A Bedrock block state's properties under the names a builder knows them by: Java's.
//
// The building tools show a block's state to the model and take the state it asks for, in Java's words: a stair
// has a `facing` and a `half`. Bedrock keeps the same things under other names and often as numbers: a stair's
// `weirdo_direction` 3 is facing north, and `upside_down_bit` 1 is the top half. This is the table between the
// two, for the properties building is about. A property with no entry here keeps Bedrock's name and value, so
// nothing is hidden and nothing is guessed.

const FLAG = { 0: 'false', 1: 'true' };

// The way a block faces is kept under several names there, and some kinds of block are turned otherwise than the rest.
// What each number and word stands for is as the game data's own table from Bedrock's states to Java's has it (names.js),
// which the tests hold these to.
const SIDE = { 0: 'down', 1: 'up', 2: 'north', 3: 'south', 4: 'west', 5: 'east' };
const PISTON = { ...SIDE, 2: 'south', 3: 'north', 4: 'east', 5: 'west' };
const DOOR = { east: 'north', south: 'east', west: 'south', north: 'west' };
const BED = { 0: 'south', 1: 'west', 2: 'north', 3: 'east' }; // a bed's way is the way its head lies from its foot
const TRAPDOOR = { 0: 'east', 1: 'west', 2: 'south', 3: 'north' };
const BELL = { 0: 'north', 1: 'east', 2: 'south', 3: 'west' };

const facingSide = block => (/^(sticky_)?piston(_arm_collision)?$|^end_rod$/.test(block) ? PISTON : SIDE);
const facingWay = block => (/(^|_)trapdoor$/.test(block) ? TRAPDOOR : /^(bell|decorated_pot)$/.test(block) ? BELL : BED);
// A small dripleaf is turned by a rule of its own, so it keeps Bedrock's name.
const facingPoint = block => (block.endsWith('_door') ? DOOR : block === 'small_dripleaf_block' ? {} : null);

// Bedrock's property -> [Java's name, Bedrock's value -> Java's]: no values where the two games write them the same. A
// function picks the values by the block.
const TABLE = {
    weirdo_direction: ['facing', { 0: 'east', 1: 'west', 2: 'south', 3: 'north' }],
    // Upside down is a stair's or a trapdoor's top half; a door's halves are upper and lower.
    upside_down_bit: ['half', { 0: 'bottom', 1: 'top' }],
    upper_block_bit: ['half', { 0: 'lower', 1: 'upper' }],
    open_bit: ['open', FLAG],
    door_hinge_bit: ['hinge', { 0: 'left', 1: 'right' }],
    pillar_axis: ['axis'],
    'minecraft:vertical_half': ['type'],
    'minecraft:facing_direction': ['facing'],
    'minecraft:cardinal_direction': ['facing', facingPoint],
    facing_direction: ['facing', facingSide],
    head_piece_bit: ['part', { 0: 'foot', 1: 'head' }],
    direction: ['facing', facingWay],
    persistent_bit: ['persistent', FLAG],
    powered_bit: ['powered', FLAG],
    lit: ['lit', FLAG],
};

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
    if (!TABLE[key]) return [key, raw];
    const [name, listed] = TABLE[key];
    const values = typeof listed === 'function' ? listed(block) : listed;
    const translated = values ? values[raw] : raw;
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
