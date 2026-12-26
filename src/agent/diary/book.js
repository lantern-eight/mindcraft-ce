// SPDX-License-Identifier: CC0-1.0
// One world's diary: the facts of the day under way, as they come in, and an entry for each day worth one. Beside them,
// what the bot thought it would like to do some time. Beside the file the bot reads, a copy a person can (diary.md).
import path from 'node:path';
import { dateOf } from '../../utils/days.js';
import { countDeed } from '../people/deed_words.js';
import { readJsonFile, writeFileAtomic, writeJsonFile } from '../scope/files.js';

const FORMAT_VERSION = 1;
const WORTH_WRITING = 3;                  // what a day's facts must weigh together to make an entry
const LONGEST_DAY_MS = 40 * 60_000;       // two of the game's days: for a clock that stands still, or a day left over
const FACTS_KEPT = 40, TALK_KEPT = 40, LINE_LENGTH = 200, IDEAS_KEPT = 5;
const MOST_ENTRIES = 300, LATEST_KEPT = 10;
const NEARBY = 48;
const LINE_WEIGHT = 0.2;                  // of a line said, beside the facts
/** Who said it, for the bot's own words. */
export const ME = 'You';

const wordsOf = text => String(text).toLowerCase().split(/[^\p{L}\p{N}_]+/u).filter(Boolean);
// `since`: when the day before was closed; `began`: when the first thing of this one happened;
// `gameDay` and `lastDay`: the game's day of the first thing and of the latest, for a day with little in it runs on
const emptyDay = at => ({ since: at, began: null, gameDay: null, lastDay: null, facts: [], deeds: [], talk: [] });
const weightOf = day => day.facts.reduce((sum, fact) => sum + fact.weight, 0) + day.deeds.length + day.talk.length * LINE_WEIGHT;
/** Everyone but the bot who said something in a day, one name for each line. */
export const speakersOf = day => day.talk.map(({ speaker }) => speaker).filter(speaker => speaker !== ME);
/** Where something was, by a name: "at home", "near Sam's mine", or null when the bot has none for it. */
export const placeWords = place => (place?.name ? `at ${place.name}` : place?.near ? `near ${place.near}` : null);
const roundedPlace = place => place && { ...place, x: Math.round(place.x), y: Math.round(place.y), z: Math.round(place.z) };

/**
 * @typedef {object} Fact - something that happened, as code saw it
 * @property {string} text - in a line, to the bot: "You finished: ..."
 * @property {number} weight - 1 for a small thing, 3 for one that makes a day
 * @property {string[]} [people]
 * @property {{x: number, y: number, z: number, dimension: string, name?: string, near?: string}|null} [place] - with the
 *   name of the place it is in, or of one near it
 *
 * @param {object} options
 * @param {string} options.world - which world this is the diary of
 * @param {string|null} [options.dir] - the folder it is kept in; null keeps it in memory alone
 * @param {string} [options.name] - whose diary it is, for the copy a person reads
 * @param {number} [options.most] - how many entries are kept
 * @param {() => number} [options.now]
 * @param {(message: string) => void} [options.warn]
 */
export function createDiary({ world, dir = null, name = 'Bot', most = MOST_ENTRIES, now = Date.now, warn = console.warn }) {
    const file = dir && path.join(dir, 'diary.json');
    const saved = file && readJsonFile(file, { warn, check: data => (Array.isArray(data?.entries) ? null : 'it has no entries') });
    let entries = (saved?.entries ?? []).filter(entry => typeof entry?.text === 'string');
    let ideas = (saved?.ideas ?? []).filter(idea => typeof idea === 'string');
    let day = { ...emptyDay(now()), ...saved?.day };
    let dirty = false;
    const change = () => { dirty = true; };
    const begin = gameDay => { change(); day.began ??= now(); day.gameDay ??= gameDay; day.lastDay = gameDay ?? day.lastDay; };

    const api = {
        world,
        // ---- The day under way ----

        /** Something happened. `gameDay`: the day the world counts, if it is known. */
        add({ text, weight = 1, people = [], place = null }, { gameDay = null } = {}) {
            begin(gameDay);
            const same = day.facts.find(fact => fact.text === text);
            if (same) { same.times++; same.at = now(); return; }
            day.facts.push({ at: now(), text, times: 1, weight, people, place: roundedPlace(place) });
            if (day.facts.length <= FACTS_KEPT) return;
            const lightest = day.facts.reduce((least, fact) => (fact.weight < least.weight ? fact : least));
            day.facts = day.facts.filter(fact => fact !== lightest);
        },
        /** Someone did something for the bot or to it, as the people's book tells it (`deed`, src/agent/people/book.js). */
        deed({ name, kind, what }, { gameDay = null } = {}) {
            begin(gameDay);
            let deed = day.deeds.find(each => each.name === name && each.kind === kind);
            if (!deed) day.deeds.push(deed = { name, kind, times: 0 });
            countDeed(deed, what);
        },
        /** Words said between the bot and someone, for the writing up alone. */
        hear(speaker, text, { gameDay = null } = {}) {
            begin(gameDay);
            day.talk = [...day.talk, { speaker, text: String(text).slice(0, LINE_LENGTH) }].slice(-TALK_KEPT);
        },
        today: () => day.facts,
        since: () => day.since,
        talk: () => day.talk,
        /** Whether the day is over and was worth an entry. `besides`: what else there was to it, a small thing each. */
        isDue: ({ gameDay = null, besides = 0 }) => day.began !== null && weightOf(day) + besides >= WORTH_WRITING
            && ((gameDay !== null && day.gameDay !== null && gameDay > day.gameDay) || now() - day.began >= LONGEST_DAY_MS),
        /** Ends the day, so what comes in from here on belongs to the next. Answers it. */
        close() { const closed = day; day = emptyDay(now()); change(); return closed; },
        /** Puts back a day that could not be written up. */
        reopen(closed) {
            day = { ...closed, facts: [...closed.facts, ...day.facts].slice(-FACTS_KEPT), deeds: [...closed.deeds, ...day.deeds], talk: [...closed.talk, ...day.talk].slice(-TALK_KEPT) };
            change();
        },

        // ---- Entries ----

        /** Writes a day up. Who and where it was about are taken from the day itself, never from the words. */
        write({ text, salience = 3, idea = null }, closed = api.close()) {
            const place = [...closed.facts].sort((a, b) => b.weight - a.weight).find(fact => fact.place)?.place ?? null;
            const entry = { at: now(), gameDay: closed.lastDay, text, salience, people: [...new Set([...closed.facts.flatMap(fact => fact.people), ...speakersOf(closed), ...closed.deeds.map(({ name: doer }) => doer)])], place };
            entries.push(entry);
            while (entries.length > most) {
                const old = entries.slice(0, -LATEST_KEPT);
                const least = old.reduce((lightest, each) => (each.salience < lightest.salience ? each : lightest));
                entries = entries.filter(each => each !== least);
            }
            if (idea) ideas = [idea, ...ideas.filter(other => other !== idea)].slice(0, IDEAS_KEPT);
            change();
            return entry;
        },
        latest: count => entries.slice(-count).reverse(),
        /** Entries with these words in them, in their people or in their place, the best match first; with none asked for, the latest. */
        search(query, limit = 8) {
            const wanted = [...new Set(wordsOf(query))];
            if (!wanted.length) return api.latest(limit);
            return entries.map(entry => {
                const words = new Set(wordsOf(`${entry.text} ${entry.people.join(' ')} ${placeWords(entry.place) ?? ''}`));
                return { entry, hits: wanted.filter(word => words.has(word) || (word.length > 3 && [...words].some(other => other.startsWith(word)))).length };
            }).filter(({ hits }) => hits > 0)
                .sort((a, b) => b.hits - a.hits || b.entry.salience - a.entry.salience || b.entry.at - a.entry.at)
                .slice(0, limit).map(({ entry }) => entry);
        },
        /** Entries that the people here, or the place the bot is in, bring to mind. */
        reminders({ people = [], at = null, dimension = null } = {}, limit = 3) {
            const here = new Set(people.map(person => person.toLowerCase()));
            const isNear = place => place && at && place.dimension === dimension && Math.hypot(place.x - at.x, place.y - at.y, place.z - at.z) <= NEARBY;
            return entries.filter(entry => isNear(entry.place) || entry.people.some(person => here.has(person.toLowerCase())))
                .sort((a, b) => b.salience - a.salience || b.at - a.at).slice(0, limit);
        },

        // ---- Ideas ----

        /** What the bot thought it would like to do, the latest first. */
        ideas: () => [...ideas],
        dropIdea(text) { ideas = ideas.filter(idea => idea !== text); change(); },

        /** Writes the diary when something in it changed. Returns whether it did. */
        save() {
            if (!dirty || !file) return false;
            writeJsonFile(file, () => ({ version: FORMAT_VERSION, world, entries, ideas, day }));
            writeFileAtomic(path.join(dir, 'diary.md'), pages(name, entries));
            dirty = false;
            return true;
        },
    };
    return api;
}

/** The diary as a person reads it. */
function pages(name, entries) {
    const dated = Map.groupBy(entries, entry => dateOf(entry.at));
    return `# The diary of ${name}\n\n${[...dated].map(([date, days]) => `## ${date}\n\n${days.map(entry => entry.text).join('\n\n')}\n`).join('\n')}`;
}
