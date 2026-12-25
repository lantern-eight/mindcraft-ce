// SPDX-License-Identifier: CC0-1.0
// A Bedrock block state as the Java state that looks like it, for what draws the world with Java's block models
// (the browser view, src/agent/browser_view/).
//
// The game data's table from Bedrock's states to Java's gives most of it. It is older than the newest Bedrock
// versions, whose states also say how a stair turns its corner and what a fence, a pane or a redstone wire joins:
// those are read from the state itself. A block the table doesn't have keeps its name, which the two games mostly
// share, with the properties builder_props.js can name in Java's terms.
import { javaProps } from './builder_props.js';
import { blocksInJava, parseState, stateKey } from './names.js';

const FLAG = { 0: 'false', 1: 'true' };
// Properties newer than the table: Bedrock's name, and what Java has for its name and value.
const NEWER = [
    [/^minecraft:corner$/, () => 'shape', value => (value === 'none' ? 'straight' : value)],
    [/^minecraft:connection_(\w+)$/, side => side, value => FLAG[value]],
    [/^redstone_(north|south|east|west)$/, side => side, value => value],
];
const DOUBLE_SLAB = /_double_slab$/;

function newerProps(props) {
    const found = {};
    for (const [key, value] of Object.entries(props)) {
        for (const [pattern, nameOf, valueOf] of NEWER) {
            const match = pattern.exec(key);
            if (match) found[nameOf(match[1])] = valueOf(value);
        }
    }
    return found;
}

/**
 * The translation for a Bedrock version's game data.
 * @param {string} version - such as '1.26.70'
 * @returns {(name: string, props: Object<string, string>) => {name: string, props: Object<string, string>}}
 */
export function drawnStatesFor(version) {
    const names = new Map();  // Bedrock name -> { java: its first state's Java name, keys: the properties the table knows }
    const states = new Map(); // Bedrock state, as stateKey writes it -> Java state
    for (const [bedrockText, javaText] of Object.entries(blocksInJava(version) ?? {})) {
        const bedrock = parseState(bedrockText), java = parseState(javaText);
        if (!names.has(bedrock.name)) names.set(bedrock.name, { java: java.name, keys: Object.keys(bedrock.props) });
        states.set(stateKey(bedrock.name, bedrock.props), java);
    }

    return (name, props) => {
        const newer = newerProps(props);
        const listed = names.get(name);
        if (!listed && DOUBLE_SLAB.test(name)) return { name: name.replace(DOUBLE_SLAB, '_slab'), props: { type: 'double' } };
        const known = listed && Object.fromEntries(listed.keys.filter(key => key in props).map(key => [key, props[key]]));
        const java = known && states.get(stateKey(name, known));
        if (!java) return { name: listed?.java ?? name, props: { ...onlyJava(javaProps(name, props)), ...newer } };
        // Bedrock pairs chests in their block entities, and the table fills in half of a pair.
        const single = java.name.endsWith('chest') && 'type' in java.props ? { type: 'single' } : {};
        return { name: java.name, props: { ...java.props, ...newer, ...single } };
    };
}

/** What javaProps could name in Java's terms: a property it keeps under Bedrock's own name is left out. */
function onlyJava(props) {
    return Object.fromEntries(Object.entries(props).filter(([key]) => !key.includes(':') && !key.endsWith('_bit')));
}
