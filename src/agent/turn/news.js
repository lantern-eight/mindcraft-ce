// SPDX-License-Identifier: CC0-1.0
// News: what the bot has to tell its models in passing, once to each. A furnace that is done, a place that has changed, a
// village that came into view: nobody asked for it, and it is no reason to wake anyone.
//
// Who has something to tell registers a teller (NEWS, points.js). A note waits here until a model reads something anyway,
// and goes under that: a tool's or a command's result, or the next message to the Brain. Every reader has it once: what the
// Task was told the Brain has still to hear, and the other way round. It stays in the conversation it was told in, where
// the lines of SITUATION (src/models/points.js), how things stand, go with one request and are gone.
import settings from '../settings.js';
import { kernelOf } from '../framework/index.js';

const KEPT = 200;   // notes kept for a reader that has not asked; past that the oldest go untold
const NAMED = 8;    // of what is left out, how many are named
const LIMIT = 5;    // with no setting

const tellers = new WeakMap();   // kernel -> the tellers registered with it, in order
const books = new WeakMap();     // kernel -> { notes, first, read }: the notes, the number of the first, and what number each reader is at

/** Adds a teller (NEWS, points.js) and returns what takes it out again. */
export function addTeller(kernel, teller) {
    if (typeof teller?.fresh !== 'function') throw new TypeError('A teller of news needs fresh(), which answers its notes');
    tellers.set(kernel, [...tellers.get(kernel) ?? [], teller]);
    return () => tellers.set(kernel, tellers.get(kernel).filter(other => other !== teller));
}

function bookOf(kernel) {
    if (!books.has(kernel)) books.set(kernel, { notes: [], first: 0, read: new Map() });
    const book = books.get(kernel);
    for (const { name, fresh } of tellers.get(kernel) ?? []) {
        // What is being read must get to the model whatever goes wrong here.
        try { book.notes.push(...fresh()); }
        catch (error) { console.warn(`[news] ${name} could not tell what it has to:`, error.message); }
    }
    const over = Math.max(0, book.notes.length - KEPT);
    book.notes.splice(0, over);
    book.first += over;
    return book;
}

/** What has happened (see NEWS), in words as it stands now, leaving out what no longer holds. */
function happenedOf(notes) {
    const lines = [];
    for (const note of notes) {
        try { lines.push(typeof note === 'function' ? note() : note); }
        catch (error) { console.warn('[news] What happened could not be put in words:', error.message); }
    }
    return lines.filter(Boolean);
}

/** The sights of one line (see NEWS) as `{ text, distance, rarity, name }`, leaving out the lines that no longer have anything to say. */
function linesOf(sights, here) {
    const byLine = new Map();
    for (const sight of sights) byLine.set(sight.line, [...byLine.get(sight.line) ?? [], sight]);
    return [...byLine].map(([line, same]) => ({ rarity: Math.max(...same.map(({ rarity }) => rarity)), name: same[0].name,
        ...line(same.map(({ what }) => what), here) })).filter(({ text }) => text);
}

/**
 * What the agent has to tell a reader now, a line each: first what has happened, all of it, then the places that have changed
 * and what came into view, the rarest and nearest first, as many lines as `notes_per_call` allows, and last what more there was.
 * @param {object} agent
 * @param {string} reader - who reads it: `brain`, `task` or `conversation`. Each has its own place in the notes
 * @param {string} [words] - what the lines go under. What that tells of already is left out
 * @returns {string[]}
 */
export function newsFor(agent, reader, words = '') {
    const kernel = kernelOf(agent);
    if (!tellers.get(kernel)?.length) return [];
    const book = bookOf(kernel);
    const unread = book.notes.slice(Math.max(0, (book.read.get(reader) ?? 0) - book.first)).filter(({ said }) => !said || !words.includes(said));
    const seen = unread.filter(note => typeof note === 'object');
    const here = agent.bot?.entity?.position ?? null;
    if (!here && unread.some(note => typeof note !== 'string')) return []; // it stands nowhere while it respawns: all of it waits until it does
    book.read.set(reader, book.first + book.notes.length);
    const most = settings.notes_per_call ?? LIMIT;
    const sights = most > 0 ? linesOf(seen, here) : [];
    sights.sort((a, b) => b.rarity - a.rarity || a.distance - b.distance);
    const left = sights.splice(most);
    const names = [...new Set(left.map(({ name }) => name))];
    return [
        ...happenedOf(unread.filter(note => typeof note !== 'object')),
        ...sights.map(({ text }) => text),
        ...left.length ? [`You came across more, and !recall has where: ${names.slice(0, NAMED).join(', ')}${names.length > NAMED ? ` and ${names.length - NAMED} other kinds` : ''}.`] : [],
    ];
}
