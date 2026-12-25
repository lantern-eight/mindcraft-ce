// SPDX-License-Identifier: CC0-1.0
// Whom a line of chat speaks to by name, told from its words alone. "Bob, come here" and "thanks bob" call Bob; "give
// Bob some iron" and "Bob is lost" only speak of him.

const GREETINGS = new Set('hey hi hello yo ok okay alright thanks thank thx ty please pls sorry no yes yeah nice good great well so and also oh hm hmm wait'.split(' '));
// After a name at the start of a line, these make it what the line is about.
const ABOUT = new Set(('is was isnt wasnt has had hasnt does did doesnt didnt said says told wants wanted needs needed will wont would went goes got gave took made '
    + 'makes died and or keeps thinks looks likes lives owns built builds stole').split(' '));
// Before a name at the end of a line, these make it what something is done to, or where.
const TOWARD = new Set(('to with for from at by near of about than like as and or is was are were help follow give ask tell find get kill hit attack fight protect guard save meet see seen '
    + 'saw watch bring take show join trust ignore call named where wheres whos who what did does has').split(' '));
const EVERYONE = new Set('everyone everybody all guys anyone anybody yall'.split(' '));

const plain = word => word.toLowerCase().replace(/['’]/g, '');
/** Whether a word is someone's name: as it is written, or without the numbers a gamertag ends in ("sam" for Sam_1987). */
const isNameOf = (word, name) => {
    const [said, full] = [word.toLowerCase(), name.toLowerCase()];
    return said === full || (said.length >= 3 && said === full.replace(/[_\d]+$/, ''));
};

/**
 * @param {string} text - a line of chat
 * @param {string[]} names - the names it might use
 * @returns {{called: string[], named: string[], everyone: boolean}} who it speaks to by name, whom it names at all,
 *   and whether it speaks to everybody
 */
export function calledIn(text, names) {
    // Each word, with the mark after it: a comma sets a name apart from the rest, and so does the end of a sentence.
    const words = [...String(text).matchAll(/@?([\p{L}\p{N}_]+(?:['’]\p{L}+)?)\s*([,:!?.]*)/gu)].map(([, word, after]) => ({ word, plain: plain(word), after }));
    const nameAt = i => words[i] && names.find(name => isNameOf(words[i].word, name));
    const first = words.findIndex(({ plain }) => !GREETINGS.has(plain));
    const last = words.length - 1;
    const afterComma = i => /[,:]/.test(words[i - 1]?.after ?? '');
    const opens = i => i === first && (i === last || words[i].after !== '' || !ABOUT.has(words[i + 1].plain));
    const closes = i => i === last && (afterComma(i) || !TOWARD.has(words[i - 1]?.plain));

    const found = new Set(), named = new Set();
    for (let i = 0; i <= last; i++) {
        const name = nameAt(i);
        if (!name) continue;
        named.add(name);
        if (opens(i) || closes(i)) found.add(name);
    }
    // "Andy and Bob, follow me", "Andy, Bob, come": names in a row at the start are called together.
    const row = [];
    for (let i = first; i >= 0 && nameAt(i); i += words[i + 1]?.plain === 'and' ? 2 : 1) row.push(i);
    if (row.length > 1 && /[,:]/.test(words[row.at(-1)].after)) for (const i of row) found.add(nameAt(i));
    const everyone = first >= 0 && ((EVERYONE.has(words[first].plain) && words[first].plain !== 'all')
        || (first > 0 && first === last && EVERYONE.has(words[first].plain)));
    return { called: [...found], named: [...named], everyone };
}
