// SPDX-License-Identifier: CC0-1.0
// Which things two short texts have in common, told from their words alone: "the wood" and "24 oak logs" are about the
// same, "build the walls" and "build the roof" are not. For lists people and bots add to in words of their own.

const FILLER = new Set(('the and for with from into onto our your their his her its some any all more most few lot lots bit bunch enough get gets getting got gather gathering collect collecting bring '
    + 'bringing fetch find make making take taking need needs needed want wants have has had will would can could should let lets that this these those them they you him she are was were been '
    + 'then than about around near next also just everyone everybody both together part parts project thing things stuff rest one two three four five six seven eight nine ten').split(' '));
// Words for the same thing, by the first five letters: each is read as the first of its row.
const SAME = [['log', 'logs', 'wood', 'timbe', 'trees', 'tree'], ['stone', 'cobbl', 'rock', 'rocks'], ['house', 'home', 'cabin', 'hut'], ['meat', 'beef', 'pork', 'porkc', 'mutto', 'chick'],
    ['wheat', 'grain'], ['bed', 'beds'], ['mine', 'minin', 'dig', 'diggi']];
const KNOWN_AS = new Map(SAME.flatMap(([first, ...rest]) => rest.map(word => [word, first])));

/** The words of a text that tell what it is about, each cut to its stem. */
export function tellingWords(text) {
    const words = String(text ?? '').toLowerCase().replace(/['’]\p{L}+/gu, '').match(/\p{L}{3,}/gu) ?? [];
    return new Set(words.filter(word => !FILLER.has(word)).map(word => {
        const stem = (word.length > 3 ? word.replace(/s$/, '') : word).slice(0, 5);
        return KNOWN_AS.get(word.slice(0, 5)) ?? KNOWN_AS.get(stem) ?? stem;
    }));
}

/** How much two texts are about the same, from 0 to 1: the share of the longer one's words that both have. */
export function alike(a, b) {
    const [one, other] = [tellingWords(a), tellingWords(b)];
    if (!one.size || !other.size) return String(a).trim().toLowerCase() === String(b).trim().toLowerCase() ? 1 : 0;
    return [...one].filter(word => other.has(word)).length / Math.max(one.size, other.size);
}

/** How many telling words of `words` are in `text`. */
export function sharedWords(words, text) {
    const other = tellingWords(text);
    return [...tellingWords(words)].filter(word => other.has(word)).length;
}
