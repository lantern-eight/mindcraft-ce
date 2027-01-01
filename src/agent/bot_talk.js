// SPDX-License-Identifier: CC0-1.0
// What bots have to say to each other. An answer to another bot brings an answer back, so two bots with nothing to do
// tell each other the same all night. Told from the words alone: whether a line asks for something, and whether it says
// anything that was not said lately. What people say, and what is said to them, is never weighed here.
import { ORDER_VERBS } from '../utils/order_verbs.js';

const LATELY_MS = 15 * 60_000;
const SAME_SHARE = 0.7; // of a line's telling words that were in one earlier line: it says that over again
const NO_CHANGE = new Set('stay wait hold sit stand keep sleep rest continue try'.split(' ')); // "stay put" asks for nothing that has to be done
const FILLER = new Set(('about after again also and another any are aren away back because been before being both but came can come could did does doing don done down each else even every few for from '
    + 'get gets getting give glad going gone good got had has have hear heard here hers him his how into its just keep keeping know last let like little make many may more most much need next not nothing now off okay '
    + 'one once only our out over own put right said same say see she should since some soon still stay staying such sure take tell than thank thanks that the their them then there these they thing things this those '
    + 'though thought too two under until was way we well went were what when where which while who will with won would yes yet you your yours '
    + 'minute minutes second seconds hour hours night morning light dark').split(' '));

/** A line's words without endings or punctuation, a position as one word. Other numbers are left out: "six minutes" after "seven minutes" is no news. */
function tellingWords(text) {
    const places = [...text.matchAll(/-?\d+\s*,\s*-?\d+(?:\s*,\s*-?\d+)?/g)].map(([at]) => at.replace(/\s/g, ''));
    const words = [...text.toLowerCase().replace(/['’]\p{L}+/gu, '').matchAll(/\p{L}{3,}/gu)].map(([word]) => word).filter(word => !FILLER.has(word));
    return new Set([...places, ...words.map(word => word.slice(0, 5))]);
}

/** Whether a line wants something of who hears it: a question, or a sentence that begins as an order or a plea. */
export function asksSomething(text) {
    if (/\?|![a-z]/i.test(text)) return true; // a question, or a command
    if (/\b(?:please|can you|could you|would you|i need|we need|need you|want you|help me)\b/i.test(text)) return true;
    return text.split(/[.!;:,\n—–]+/).some(part => {
        const verb = part.trim().toLowerCase().match(/^(?:and |then |so |now )?(\p{L}+)/u)?.[1];
        return ORDER_VERBS.has(verb) && !NO_CHANGE.has(verb);
    });
}

/** Whether two lines say the same: the same numbers, and the same words or most of their telling words in common. */
export function saysTheSame(a, b) {
    const plain = text => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), numbers = text => (text.match(/\d+/g) ?? []).join();
    if (numbers(a) !== numbers(b)) return false;
    const [one, other] = [a, b].map(tellingWords);
    if (!one.size || !other.size) return plain(a) === plain(b);
    return [...one].filter(word => other.has(word)).length / Math.max(one.size, other.size) >= SAME_SHARE;
}

/** Remembers what one bot told the others, to tell whether its next line adds anything. */
export function createBotTalk({ now = Date.now } = {}) {
    let said = []; // { words, at }
    return {
        /** Whether the line asks for something, or tells what no line of the bot's told in the last quarter of an hour. */
        isNews(text) {
            if (asksSomething(text)) return true;
            said = said.filter(({ at }) => now() - at < LATELY_MS);
            const words = [...tellingWords(text)];
            return words.length > 0 && !said.some(line => words.filter(word => line.words.has(word)).length / words.length >= SAME_SHARE);
        },
        say(text) { said.push({ words: tellingWords(text), at: now() }); },
    };
}
