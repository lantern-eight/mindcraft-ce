// SPDX-License-Identifier: CC0-1.0
// A job's short list of tools: a fixed core (core.js), a tool that finds the others by words, and one that runs a tool
// it found by name. The list is made once, when the job starts, so the start of every request of the job reads the
// same and a provider's prompt cache holds.
//
// Nothing here runs a game tool. A call through useTool is handed back as the call it stands for, and the Task's loop
// runs that one as if the model had made it: the same checks, blocks and grants.
import { functionTool, validateArguments } from '../agents/structured.js';
import { CORE_TOOLS } from './core.js';

const MOST_FOUND = 8;

const USE = functionTool('useTool', 'Run a tool that findTools showed you and that is not on your own list.', {
    name: { type: 'string', description: 'The tool\'s name, as findTools writes it.' },
    args: { type: 'object', description: 'The tool\'s arguments by name, such as {"item_name": "raw_iron", "num": 8}. {} for none.' },
}, ['name']);
const find = others => functionTool('findTools', 'Find more tools by what they do. It answers with each one\'s name and '
    + `arguments, to run with useTool. Tools to find: ${others.join(', ')}.`,
{ query: { type: 'string', description: 'A few words, such as "smelt ore" or "trade villager".' } });

const nameOf = tool => tool.function.name;
// Text as words to compare: "goToCoordinates" is go, to, coordinates, and endings are dropped, so "smelting" finds
// "smelt" and "chests" finds "chest".
const stem = word => word.length > 4 ? word.replace(/(?:ing|ed|es|s)$/, '') : word;
const wordsOf = text => String(text).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(word => word.length > 1).map(stem);

// Words that say nothing of what a tool does.
const EMPTY = new Set(['to', 'an', 'the', 'of', 'my', 'and', 'or', 'for', 'in', 'on', 'at', 'it', 'is', 'with', 'from', 'into', 'some', 'tool', 'tools', 'how', 'can']);

/** How well a tool fits the words asked for: its name counts most, then its description, then its arguments. */
function fit(tool, words) {
    const { name, description, parameters } = tool.function;
    const places = [[4, wordsOf(name)], [2, wordsOf(description)],
        [1, wordsOf(Object.entries(parameters.properties).map(([key, value]) => `${key} ${value.description ?? ''}`).join(' '))]];
    return words.reduce((sum, word) => sum + (places.find(([, there]) => there.some(other => other.startsWith(word) || (other.length > 2 && word.startsWith(other))))?.[0] ?? 0), 0);
}

/** One tool in full, in few words: `smeltItem(item_name: string, num?: integer): what it does`, then its arguments. */
function describe({ function: { name, description, parameters: { properties, required = [] } } }) {
    const entries = Object.entries(properties);
    const kind = value => value.enum ? value.enum.join('|') : value.type;
    const signature = entries.map(([key, value]) => `${key}${required.includes(key) ? '' : '?'}: ${kind(value)}`).join(', ');
    return [`${name}(${signature}): ${description}`, ...entries.filter(([, value]) => value.description).map(([key, value]) => `  ${key}: ${value.description}`)].join('\n');
}

export class ShortToolList {
    /**
     * @param {() => object[]} available - the definitions of every tool the agent has now
     */
    constructor(available) {
        this.available = available;
        const tools = available();
        const core = tools.filter(tool => CORE_TOOLS.has(nameOf(tool)));
        const others = tools.filter(tool => !CORE_TOOLS.has(nameOf(tool))).map(nameOf);
        /** What the job is offered, for as long as it lasts. */
        this.offered = [...core, find(others), USE];
    }

    /**
     * What a call to one of this list's own two tools comes to; null for any other call. A call that can't be read throws
     * with what is wrong.
     * @returns {{text: string}|{call: object}|null} the answer, or the call it stands for
     */
    open(call) {
        if (call.name === 'findTools') {
            validateArguments(this.offered.at(-2), call.arguments);
            return { text: this.find(call.arguments.query) };
        }
        if (call.name !== 'useTool') return null;
        // A model may write the arguments as text, or leave them out.
        let args = call.arguments.args ?? {};
        if (typeof args === 'string') {
            try { args = args.trim() ? JSON.parse(args) : {}; } catch { /* told below as what it is */ }
        }
        validateArguments(USE, { ...call.arguments, args });
        const name = call.arguments.name.trim().replace(/^!/, '');
        if (name === 'findTools' || name === 'useTool') throw new Error(`Call ${name} itself, not through useTool.`);
        return { call: { ...call, name, arguments: args } };
    }

    find(query) {
        const tools = this.available(), words = [...new Set(wordsOf(query))].filter(word => !EMPTY.has(word));
        const found = tools.map(tool => ({ tool, fits: fit(tool, words) })).filter(({ fits }) => fits > 0).sort((a, b) => b.fits - a.fits);
        if (!found.length) return `No tool fits "${query}". Try other words, or one of these names: ${tools.filter(tool => !CORE_TOOLS.has(nameOf(tool))).map(nameOf).join(', ')}.`;
        const [own, others] = [found.filter(({ tool }) => CORE_TOOLS.has(nameOf(tool))), found.filter(({ tool }) => !CORE_TOOLS.has(nameOf(tool)))];
        return [
            ...(others.length ? ['Run these with useTool:', ...others.slice(0, MOST_FOUND).map(({ tool }) => describe(tool))] : []),
            ...(own.length ? [`On your own list already: ${own.slice(0, MOST_FOUND).map(({ tool }) => nameOf(tool)).join(', ')}.`] : []),
        ].join('\n');
    }
}
