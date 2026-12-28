// SPDX-License-Identifier: CC0-1.0
// Which parts of the shared project list are an amount of an item, told from their words: "gather wool" is one and "build
// the roof" is not. Models write "mine cobblestone for the walls (about 200 blocks)" and leave out the item and the count,
// and then nobody can say when it is done. What the words tell is filled in; what they leave open is asked for.

const GETS = '(?:gather|collect|mine|chop|cut|shear|harvest|smelt|cook|bake|fetch|get|farm)', MAKES = '(?:craft|make|brew)';
const VERB = new RegExp(`^(?:(?:first|also|please|to)\\s+)*(${GETS}|${MAKES})\\s+(?:up\\s+|down\\s+|together\\s+)?(.+)$`);
const SETS_OUT = /\bgo (?:and|to)\b/g;
const CLAUSES = /[,;:()[\]]|\bthen\b|\band\b|&/;
// Where the thing that is got ends, and what is told of it begins.
const AFTER = /\s+(?:for|from|in|inside|at|near|by|with|on|under|around|along|until|till|so|if|using|as|where|out|off|to|into|onto|back|home|across|ready|per)\b.*$/;
const CARRIED = /\s(?:to|into|onto|off|back|home|across|ready)\b/; // "get the sheep into the pen" gets nobody a sheep
const QUANTITY = /\b(?:stacks?|pieces?|pairs?|lots?|bunch|couple|rest) of\b|\b(?:an?|the|some|any|all|more|most|enough|few|spare|extra|about|around|roughly|at least|up to|our|your|my|their|of|\d+)\b/g;
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, dozen: 12 };
const NUMBER = `\\d+|${Object.keys(WORDS).join('|')}`;
const LEADING = new RegExp(`^(?:(?:about|around|roughly|at least|up to|the|some|another|a)\\s+)*(${NUMBER})\\b(?!\\s*(?:by|x)\\b)`);
const IN_ALL = /(?<![\d-]|\bby )\b(\d+)\s+(?:blocks?|pieces|items|of (?:them|it|each)|in all|total|altogether|or so|is enough)\b(?!\s*(?:high|wide|deep|long|tall|away|down|up|north|south|east|west|from))/g;
const BUILT = new Set(['wall', 'fence', 'stair', 'gate', 'path', 'light']); // made of blocks where they stand, more often than crafted
// Bedrock's data still lists these from before each kind had a name of its own, and nobody ever holds one.
const OLD_NAMES = new Set(['wool', 'log', 'planks', 'wood', 'leaves', 'sapling', 'carpet', 'fence']);
const SEVERAL_OF = { wood: 'log', timber: 'log' };

const singular = word => (/(?:ss|us)$/.test(word) ? word : word.replace(/ves$/, 'f').replace(/([^aeiou])ies$/, '$1y').replace(/(sh|ch|x)es$/, '$1').replace(/s$/, ''));
const wordsOf = text => text.split(/[\s_]+/).filter(Boolean).map(singular);
const plain = name => name.replace(/_/g, ' ');

const read = new WeakMap(); // the game's items -> their names by the words in them
function namesOf(items) {
    if (!read.has(items)) {
        const exact = new Map(), byLast = new Map();
        for (const name of Object.keys(items)) {
            if (!/^[a-z0-9_]+$/.test(name) || OLD_NAMES.has(name)) continue;
            const words = wordsOf(name), last = words.at(-1);
            exact.set(words.join(' '), name);
            byLast.set(last, [...(byLast.get(last) ?? []), name]);
        }
        read.set(items, { exact, byLast });
    }
    return read.get(items);
}

/** What a few words name: `{ item }`, one of several, `{ such }` with an example, or null when that is no item. */
function itemNamed(phrase, items) {
    const { exact, byLast } = namesOf(items), said = phrase.replace(QUANTITY, ' ').trim(), words = wordsOf(said), whole = said.replace(/\s+/g, '_');
    if (!words.length) return null;
    if (exact.has(words.join(' ')) && Object.hasOwn(items, whole)) return { item: whole }; // bricks are not a brick
    for (let from = 0; from < words.length; from++) {
        const item = exact.get(words.slice(from).join(' '));
        if (item) return { item };
    }
    const last = SEVERAL_OF[words.at(-1)] ?? words.at(-1), some = byLast.get(last);
    // The one most of the words are about: "white beds", then an oak or a white one, and else any.
    return some ? { such: some.find(name => words.length > 1 && wordsOf(name).includes(words.at(-2))) ?? some.find(name => /^(?:oak|white)_/.test(name)) ?? some[0] } : null;
}

/** What comes out of the fire, for what is put in: "cook 20 beef" is about 20 cooked beef. */
const cooked = (name, items) => [`cooked_${name}`, `${name.replace(/^raw_|_ore$/g, '')}_ingot`].find(each => items[each]) ?? name;
const cookedNamed = (named, items) => named && Object.fromEntries(Object.entries(named).map(([key, name]) => [key, cooked(name, items)]));

const numberIn = phrase => { const found = phrase.match(LEADING)?.[1]; return found ? WORDS[found] ?? Number(found) : null; };
/** How many the words say, when they say one number for it. */
function countIn(phrase, words) {
    if (/\bstacks?\b/.test(words)) return null; // of how many depends on the item
    const leading = numberIn(phrase);
    if (leading) return leading;
    const all = [...words.matchAll(IN_ALL)];
    return all.length === 1 ? Number(all[0][1]) : null;
}

/** What a part gets or makes, by its words: `{ named, phrase }` for each thing, none when it is about something else. */
function thingsGot(words, items) {
    const things = [];
    let verb = null;
    for (const clause of words.replace(SETS_OUT, ' ').split(CLAUSES).map(each => each.trim()).filter(Boolean)) {
        const [, does, object] = clause.match(VERB) ?? [];
        if (does) verb = does;
        const phrase = (object ?? clause).replace(AFTER, ''), found = CARRIED.test(` ${object ?? clause}`) ? null : itemNamed(phrase, items);
        const named = /^(?:smelt|cook|bake)$/.test(verb) ? cookedNamed(found, items) : found;
        const built = does && new RegExp(`^${MAKES}$`).test(verb) && BUILT.has(wordsOf(phrase).at(-1));
        if (!things.length && (!does || !named || built)) return []; // it begins with something else, and that is what it is
        // A later thing without a verb of its own goes with the one before: "a wooden pickaxe and a stone pickaxe".
        if (named && !built && (does || named.item)) things.push({ named, phrase });
    }
    return things;
}

/**
 * Makes a part of a project one that can be counted, when it gets or makes something.
 * @param {{what: string, item?: string, count?: number}} part - as a model wrote it
 * @param {Record<string, {stackSize?: number}>|undefined} items - the game's items, by name
 * @returns {object} the part, with `item` and `count` where its words tell them, or with `unclear`: what has to be added
 */
export function withAmount(part, items) {
    if (!items || typeof part.what !== 'string') return part;
    const words = part.what.toLowerCase().replace(/minecraft:/g, '').replace(/\s+/g, ' ').trim(), things = thingsGot(words, items);
    const quoted = `"${part.what.trim().slice(0, 80)}"`;
    const given = part.item ? String(part.item).trim().toLowerCase().replace(/^minecraft:/, '').replace(/[\s_]+/g, '_') : null;
    if (given) {
        const named = Object.hasOwn(items, given) && !OLD_NAMES.has(given) ? { item: given } : itemNamed(plain(given), items);
        if (!named?.item) return { ...part, unclear: `${quoted}: there is no item "${part.item}". Give its exact name${named ? `, such as ${named.such}` : ', or leave it out if nothing is to be counted'}` };
        const phrase = things.find(thing => thing.named.item === named.item || things.length === 1)?.phrase ?? '';
        const count = part.count ?? countIn(phrase || words, words) ?? (/^an? /.test(phrase) || items[named.item].stackSize === 1 ? 1 : null);
        return count === null ? { ...part, item: named.item, unclear: `${quoted} needs a count: how many ${plain(named.item)}. A guess will do` } : { ...part, item: named.item, count };
    }
    if (!things.length) return part;
    const [{ named, phrase }] = things;
    if (things.length === 1 && named.item) {
        const count = part.count ?? countIn(phrase, words) ?? (/^an? /.test(phrase) ? 1 : null);
        if (count) return { ...part, item: named.item, count };
    }
    return { ...part, unclear: `${quoted} gets or makes something, so it needs an item and a count (such as "item": "${named.item ?? named.such}", "count": ${part.count ?? 'how many'}), and is then counted for you. `
        + `A guess at how many will do${things.length > 1 ? ', and each thing is a part of its own' : ''}. If nothing is to be counted, say what is done instead, such as "build the roof"` };
}
