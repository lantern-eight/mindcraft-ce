// SPDX-License-Identifier: CC0-1.0
// Whom a line of chat speaks to by name, told from its words alone. "Bob, come here" and "thanks bob" call Bob; "give
// Bob some iron" and "Bob is lost" only speak of him.
import { ORDER_VERBS } from '../../utils/order_verbs.js';

const HAILS = new Set('hey hi hello yo thanks thank thx ty please pls sorry ok okay alright good'.split(' '));
const GREETINGS = new Set([...HAILS, ...'no yes yeah nice great well so and also oh hm hmm wait'.split(' ')]);
// After a name at the start of a line, these make it what the line is about.
const ABOUT = new Set(('is was isnt wasnt has had hasnt does did doesnt didnt said says told wants wanted needs needed will wont would went goes got gave took made '
    + 'makes died and or keeps thinks looks likes lives owns built builds stole').split(' '));
// Before a name at the end of a line, these make it what something is done to, or where.
const TOWARD = new Set(('to with for from at by near of about than like as and or is was are were help follow give ask tell find get kill hit attack fight protect guard save meet see seen '
    + 'saw watch bring take show join trust ignore call named where wheres whos who what did does has').split(' '));
// "Guys" is only ever said to them. The others are as often spoken of.
const YOU_ALL = new Set('guys yall'.split(' '));
const EVERYONE = new Set([...YOU_ALL, ...'everyone everybody anyone anybody all'.split(' ')]);
// "Anyone got food", without its question mark.
const ASKED = new Set('got have has want wants wanna need needs know seen here up around there home online awake'.split(' '));

const FIRST_STAND_IN = 0xE000; // of Unicode's private use, which is no word of anyone's
const plain = word => word.toLowerCase().replace(/['’]/g, '');
/** A name without the numbers a gamertag ends in ("sam" for Sam_1987, "cool guy" for Cool Guy 77), which is how most write it. */
const shortened = name => name.toLowerCase().replace(/[_\d\s]+$/, '');
/** The word a gamertag starts with, when a number comes right after it ("robin" for robin22xy). It isn't taken for the name when it is a common one. */
const startOf = name => name.toLowerCase().match(/^\p{L}{4,}(?=\d)/u)?.[0];
const isWord = word => [GREETINGS, ABOUT, TOWARD, EVERYONE, ASKED, ORDER_VERBS].some(words => words.has(word));
const isShortFor = (word, name) => word.length >= 3 && (word === shortened(name) || (word === startOf(name) && !isWord(word)));
const escaped = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Puts one letter in place of each name that a search for words would take apart ("Cool Guy 77", "Some-One"): the
 * name's own, or for a short form the one as many places further on as there are names.
 */
function withStandIns(text, names) {
    const apart = (ways, from) => ways.map((way, i) => ({ way, i: from + i })).filter(({ way }) => way.length >= 3 && !/^[\p{L}\p{N}_]+$/u.test(way)).sort((a, b) => b.way.length - a.way.length);
    return [...apart(names, 0), ...apart(names.map(shortened), names.length)].reduce((line, { way, i }) =>
        line.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${escaped(way)}(?![\\p{L}\\p{N}_])`, 'giu'), String.fromCharCode(FIRST_STAND_IN + i)), text.replace(/[-]/g, ''));
}

/** Whether the words speak to everybody: `first` is where they start, past any greeting. */
function callsEveryone(words, first, afterComma) {
    const last = words.length - 1;
    if (first < 0) return false;
    const hailed = words.slice(0, first).some(({ plain }) => HAILS.has(plain));
    const { plain: opening, after } = words[first], next = words[first + 1]?.plain;
    if (YOU_ALL.has(opening)) return true;
    if (EVERYONE.has(opening) && opening !== 'all') {
        if (hailed || after || first === last || ORDER_VERBS.has(next)) return true;
        if (ABOUT.has(next) && !(opening.startsWith('any') && ASKED.has(next))) return false;
        return /\?/.test(words[last].after) || (opening.startsWith('any') && ASKED.has(next));
    }
    // At the end: "come here everyone", "good morning everyone".
    if (last === 0 || !EVERYONE.has(words[last].plain)) return false;
    if (afterComma(last)) return true;
    if (TOWARD.has(words[last - 1].plain)) return false;
    if (words[last].plain === 'all') return hailed && first === last;
    return YOU_ALL.has(words[last].plain) || HAILS.has(words[0].plain) || (ORDER_VERBS.has(opening) && first !== last - 1);
}

/**
 * @param {string} text - a line of chat
 * @param {string[]} names - the names it might use
 * @returns {{called: string[], named: string[], everyone: boolean, shared: {names: string[], called: boolean}|null}} who it
 *   speaks to by name, whom it names at all, whether it speaks to everybody, and the names a short form in it could
 *   mean when there are several, with whether it speaks to one of them
 */
export function calledIn(text, names) {
    // Each word, with the mark after it: a comma sets a name apart from the rest, and so does the end of a sentence.
    const words = [...withStandIns(String(text), names).matchAll(/@?([\p{L}\p{N}_-]+(?:['’]\p{L}+)?)\s*([,:!?.]*)/gu)].map(([, word, after]) => ({ word, plain: plain(word), after }));
    // The names a word can mean: one, or each that is shortened to it.
    const namesOf = word => {
        const standIn = word.charCodeAt(0) - FIRST_STAND_IN;
        if (names[standIn]) return [names[standIn]];
        const short = names[standIn - names.length] ? shortened(names[standIn - names.length]) : word;
        const whole = names.find(name => name.toLowerCase() === short);
        return whole ? [whole] : names.filter(name => isShortFor(short, name));
    };
    const meant = words.map(({ word }) => namesOf(word.toLowerCase()));
    const first = words.findIndex(({ plain }) => !GREETINGS.has(plain));
    const last = words.length - 1;
    const afterComma = i => /[,:]/.test(words[i - 1]?.after ?? '');
    const opens = i => i === first && (i === last || words[i].after !== '' || !ABOUT.has(words[i + 1].plain));
    const closes = i => i === last && (afterComma(i) || !TOWARD.has(words[i - 1]?.plain));

    const found = new Set(), named = new Set();
    let shared = null;
    const calls = i => { if (meant[i].length === 1) found.add(meant[i][0]); else shared = { names: meant[i], called: true }; };
    for (let i = 0; i <= last; i++) {
        if (!meant[i].length) continue;
        if (meant[i].length === 1) named.add(meant[i][0]);
        else shared ??= { names: meant[i], called: false };
        if (opens(i) || closes(i)) calls(i);
    }
    // "Andy and Bob, follow me", "Andy, Bob, come": names in a row at the start are called together.
    const row = [];
    for (let i = first; i >= 0 && meant[i]?.length; i += words[i + 1]?.plain === 'and' ? 2 : 1) row.push(i);
    if (row.length > 1 && /[,:]/.test(words[row.at(-1)].after)) for (const i of row) calls(i);
    return { called: [...found], named: [...named], everyone: callsEveryone(words, first, afterComma), shared };
}
