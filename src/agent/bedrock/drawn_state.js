// SPDX-License-Identifier: CC0-1.0
// A Bedrock block state as the Java state that looks like it, for what draws the world with Java's block models
// (the browser view, src/agent/browser_view/).
//
// The game data's table from Bedrock's states to Java's gives most of it. The table is older than the newest Bedrock
// versions, so what it lacks is made up for here:
//   - a property their states have gained (how a stair turns its corner, what a fence joins) is read from the state;
//   - a block they have gained is read as the table has its kind: a calcite wall as a cobblestone wall;
//   - a state it leaves out is the nearest one it has of the block.
// A block with no kind in the table keeps its name, which the two games mostly share, with the properties that can be
// named in Java's terms.
import { javaProps } from './builder_props.js';
import { blocksInJava, parseState, stateKey } from './names.js';

const FLAG = { 0: 'false', 1: 'true' };
const same = value => value;

// Bedrock's name for a property -> what Java calls it, and its value there.
const GAINED = [
    [/^minecraft:corner$/, () => 'shape', value => (value === 'none' ? 'straight' : value)],
    [/^minecraft:connection_(\w+)$/, same, value => FLAG[value]],
    [/^redstone_(north|south|east|west)$/, same, same],
    [/^bottom$/, () => 'bottom', value => FLAG[value]],
];
// The same for blocks with no kind in the table: ice crystals, icicles and shelf mushrooms.
const OF_NEW_KINDS = [
    [/^minecraft:block_face$/, () => 'facing', same],
    [/^hanging$/, () => 'vertical_direction', value => (value === '1' ? 'down' : 'up')],
    [/^dripstone_thickness$/, () => 'thickness', value => (value === 'merge' ? 'tip_merge' : value)],
    [/^attached_bit$/, () => 'attached', value => FLAG[value]],
    [/^growth$/, () => 'age', same],
];

function translate(props, table) {
    const found = {};
    for (const [key, value] of Object.entries(props)) {
        for (const [pattern, nameOf, valueOf] of table) {
            const match = pattern.exec(key);
            if (match) found[nameOf(match[1])] = valueOf(value);
        }
    }
    return found;
}

/** A state of a block with no kind in the table: what this file and builder_props.js can name in Java's terms. */
function ofNewKind(name, props) {
    const found = translate(props, OF_NEW_KINDS);
    const rest = Object.fromEntries(Object.entries(props).filter(([key]) => !OF_NEW_KINDS.some(([pattern]) => pattern.test(key))));
    // A property that keeps Bedrock's own name says nothing to a Java model.
    const named = Object.entries(javaProps(name, rest)).filter(([key]) => !key.includes(':') && !key.endsWith('_bit'));
    return { ...Object.fromEntries(named), ...found };
}

// What a kind of block is named for in the table: every kind made of wood is there in spruce, and walls in cobblestone.
const MATERIALS = ['spruce', 'cobblestone'];

/**
 * The translation for a Bedrock version's game data.
 * @param {string} version - such as '1.26.70'
 * @returns {(name: string, props: Object<string, string>) => {name: string, props: Object<string, string>}}
 */
export function drawnStatesFor(version) {
    const blocks = new Map(); // Bedrock name -> { states: [{ props, java }], byKey: a state as stateKey writes it -> java }
    for (const [bedrockText, javaText] of Object.entries(blocksInJava(version) ?? {})) {
        const { name, props } = parseState(bedrockText), java = parseState(javaText);
        if (!blocks.has(name)) blocks.set(name, { states: [], byKey: new Map() });
        blocks.get(name).states.push({ props, java });
        blocks.get(name).byKey.set(stateKey(name, props), java);
    }

    /** The Java state the table has for a block it lists: that very state's, or the nearest one's. */
    function listed(name, props) {
        const { states, byKey } = blocks.get(name);
        const known = Object.fromEntries(Object.keys(states[0].props).filter(key => key in props).map(key => [key, props[key]]));
        const exact = byKey.get(stateKey(name, known));
        if (exact) return exact;
        const shared = state => Object.entries(known).filter(([key, value]) => state.props[key] === value).length;
        return states.reduce((nearest, state) => (shared(state) > shared(nearest) ? state : nearest)).java;
    }

    /** The same for a block the table doesn't list, from one of its kind; null when it has none. */
    function ofItsKind(name, props) {
        const words = name.split('_');
        for (let made = 1; made < words.length; made++) { // the longest name of a kind first: `fence_gate` before `gate`
            const kind = words.slice(made).join('_');
            const material = MATERIALS.find(each => blocks.has(`${each}_${kind}`));
            if (!material) continue;
            const java = listed(`${material}_${kind}`, props);
            return { name: java.name.replace(material, words.slice(0, made).join('_')), props: java.props };
        }
        return null;
    }

    return (name, props) => {
        const gained = translate(props, GAINED);
        const java = blocks.has(name) ? listed(name, props) : ofItsKind(name, props);
        if (!java) return { name, props: { ...ofNewKind(name, props), ...gained } };
        // Bedrock pairs chests in their block entities, and the table fills in half of a pair.
        const single = java.name.endsWith('chest') && 'type' in java.props ? { type: 'single' } : {};
        return { name: java.name, props: { ...java.props, ...gained, ...single } };
    };
}
