// SPDX-License-Identifier: CC0-1.0
// The people the bot knows: when it met each of them, what they did for it or to it, and what it noted about them. One
// file for the bot, whatever world it is in, since a player is the same one everywhere. What they are to the bot is
// worked out from this each time (standing.js), never written down.
import { readJsonFile, writeJsonFile } from '../scope/files.js';
import { DAY_MS, dayOf, daysAgo } from '../../utils/days.js';
import { DEEDS, standingOf } from './standing.js';

const FORMAT_VERSION = 1;
const DEEDS_KEPT = 40, NOTES_KEPT = 12, NOTE_LENGTH = 160, SAME_WORDS = 0.8;
const TOLD_FOR_DAYS = 7, DEEDS_TOLD = 3, NOTES_TOLD = 5;

const wordsIn = text => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
/** Whether two notes say the same: nearly every word of the shorter one is in the other. */
function saysTheSame(a, b) {
    const [shorter, longer] = [wordsIn(a), wordsIn(b)].sort((x, y) => x.size - y.size);
    return [...shorter].filter(word => longer.has(word)).length >= shorter.size * SAME_WORDS;
}

/** "3 bread and an iron pickaxe" */
export function itemWords(items) {
    const each = Object.entries(items).map(([name, count]) => {
        const words = name.replaceAll('_', ' ');
        return count > 1 ? `${count} ${words}` : `${/^[aeiou]/.test(words) ? 'an' : 'a'} ${words}`;
    });
    return each.length > 1 ? `${each.slice(0, -1).join(', ')} and ${each.at(-1)}` : each[0] ?? 'something';
}

const times = (count, verb) => (count > 1 ? `${verb} ${count} times` : verb);
const IN_WORDS = {
    gift: deed => `Gave you ${itemWords(deed.items ?? {})}`,
    hit: deed => times(deed.times, 'Hit you'),
    killed: deed => times(deed.times, 'Killed you'),
};
/** A deed in words, or null for one that is not told by itself. */
export const deedWords = (deed, now) => (IN_WORDS[deed.kind] ? `${IN_WORDS[deed.kind](deed)} ${daysAgo(deed.at, now)}` : null);

/**
 * @param {object} [options]
 * @param {string|null} [options.file] - where it is kept; null keeps it in memory alone
 * @param {() => number} [options.now]
 * @param {(message: string) => void} [options.warn]
 */
export function createPeople({ file = null, now = Date.now, warn = console.warn } = {}) {
    const people = new Map(); // name in lower case -> person
    let dirty = false;

    const saved = file && readJsonFile(file, { warn, check: data => (Array.isArray(data?.people) ? null : 'it lists no people') });
    for (const person of saved?.people ?? []) {
        if (typeof person?.name !== 'string') continue;
        people.set(person.name.toLowerCase(), { met: now(), seen: now(), days: 1, ...person,
            deeds: (person.deeds ?? []).filter(deed => DEEDS.includes(deed?.kind)), notes: (person.notes ?? []).filter(note => typeof note?.text === 'string') });
    }

    const get = name => people.get(String(name).toLowerCase()) ?? null;
    function change(name) {
        dirty = true;
        const person = get(name);
        if (person) return person;
        const at = now();
        const made = { name, met: at, seen: at, days: 1, deeds: [], notes: [] };
        people.set(name.toLowerCase(), made);
        return made;
    }
    /** Today's deed of a kind, made if there is none. */
    function deedToday(person, kind) {
        const at = now();
        let deed = person.deeds.find(each => each.kind === kind && dayOf(each.at) === dayOf(at));
        if (!deed) {
            deed = { kind, times: 0 };
            person.deeds = [...person.deeds, deed].slice(-DEEDS_KEPT);
        }
        deed.at = at;
        return deed;
    }

    const api = {
        get,
        /** Everyone the bot knows, whom it saw last first. */
        known: () => [...people.values()].sort((a, b) => b.seen - a.seen),
        /** The bot has them before it, or they have spoken with it. */
        met(name) {
            const person = change(name);
            const at = now();
            if (dayOf(at) !== dayOf(person.seen)) person.days++;
            person.seen = at;
        },
        /** Someone did something for the bot or to it: a `gift` ({ what, count }), a `hit`, or `killed`. */
        did(name, kind, { what = null, count = 1 } = {}) {
            api.met(name);
            const deed = deedToday(get(name), kind);
            deed.times++;
            if (what) deed.items = { ...deed.items, [what]: (deed.items?.[what] ?? 0) + count };
        },
        /** How someone treated the bot today, from -2 (badly) to 2 (very well). The last word for a day stands. */
        treated(name, value) { Object.assign(deedToday(change(name), 'treated'), { value: Math.max(-2, Math.min(2, value)) }); },
        /** Keeps a fact about someone. */
        note(name, text) {
            const fact = String(text).replace(/\s+/g, ' ').trim().slice(0, NOTE_LENGTH);
            if (!fact) return;
            const person = change(name);
            person.notes = [...person.notes.filter(note => !saysTheSame(note.text, fact)), { at: now(), text: fact }].slice(-NOTES_KEPT);
        },
        standing: name => { const person = get(name); return person && standingOf(person, now()); },
        /** What the bot knows of someone, in a line, or null for a stranger. */
        about(name) {
            const person = get(name);
            if (!person) return null;
            const at = now();
            const lately = person.deeds.filter(deed => at - deed.at < TOLD_FOR_DAYS * DAY_MS).map(deed => deedWords(deed, at)).filter(Boolean).slice(-DEEDS_TOLD);
            const notes = person.notes.slice(-NOTES_TOLD).map(note => note.text);
            return [`${person.name}: ${standingOf(person, at)}`, `You met ${daysAgo(person.met, at)}`, ...lately, ...(notes.length ? [`You noted: ${notes.join(' ')}`] : [])]
                .map(part => part.replace(/\.?$/, '.')).join(' ');
        },
        /** What people did since a moment: [{ name, text }]. */
        deedsSince: since => [...people.values()].flatMap(person => person.deeds.filter(deed => deed.at >= since)
            .map(deed => ({ name: person.name, text: deedWords(deed, now()) })).filter(({ text }) => text)),
        /** Writes the book when something in it changed. Returns whether it did. */
        save() {
            if (!dirty || !file) return false;
            writeJsonFile(file, () => ({ version: FORMAT_VERSION, people: [...people.values()] }));
            dirty = false;
            return true;
        },
    };
    return api;
}
