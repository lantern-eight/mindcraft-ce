// SPDX-License-Identifier: CC0-1.0
// The shared project list of one world: what the bots of this MindServer and the people with them do together, in parts
// that one of them takes at a time. The MindServer holds it, and does one thing after another, so two who reach for the
// same part can't both have it.
//
// This is the list and its rules, with an injected clock. It knows nothing of sockets, files or models: who is there and
// what each has is told to it, and what somebody has to be told comes out as events (`sweep`, and what each change answers).
//
// A project: { id, name, why, by, asker, request, at, closedAt, parts, team }. `asker` is the person who asked for it, or
// null for a bot's own idea; `request` their words; `team` the bots that work or worked on it.
// A part: { id, key, text, item, count, place, state, who, person, since, movedAt, had, used, laid, note, given, left, offered, reopened, askedAt }.
// - `state`: 'open', 'taken', 'done' or 'stuck' (open to others, with why in `note`).
// - `who` has it, or did it; `person`: that is a person. `given`: somebody else gave it to them.
// - `had`: how many of the item were counted for it, those the bots `used` since included, and `kept`, once it is done, how many of those are still
//   there. `laid`: where some of the used ones stand, which is nobody's to read (counting.js). `movedAt`: when it last got anywhere.
// - `reopened`: how often it came open again after somebody had it.
// - `left`: the bots that gave it up, `offered`: those it was offered to since it was last open.
import { randomUUID } from 'node:crypto';
import { alike, sharedWords } from '../../utils/telling_words.js';
import { likedBy } from '../../utils/likes.js';
import { notAnItem, tidyItemName } from '../../utils/item_names.js';
import { countParts, stillNeeds } from './counting.js';

const MINUTE = 60_000;
export const LIMITS = {
    away: 3 * MINUTE,         // out of the game so long, a bot's part is open again
    dead: 3 * MINUTE,         // back from a death so long without a job
    quiet: 20 * MINUTE,       // its part got nowhere so long; and a person is asked how theirs goes
    settle: 8_000,            // a new open part is offered only after this: those who heard the request may be taking it
    ownGoals: 45_000,         // what bots are after by themselves is looked at once it has stood this long: they are still settling in
    askShare: 15 * MINUTE,    // and no sooner than this after the last time one was asked to put it on the list
    offer: 60_000,            // how long one bot has to take what it was offered
    sameRequest: 5 * MINUTE,  // two bots that write down what the same person asked, within this, heard one request
};
const MOST_PROJECTS = 12, MOST_PARTS = 16, DONE_KEPT = 5, CHANGES_KEPT = 30;
const TEXT = 160;
const SAME_NAME = 0.6;

const short = (value, length = TEXT) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, length);
const sameName = (a, b) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase();
/** A part in few words: "#4 24 oak_log". */
export const partName = part => `#${part.id} ${part.item && !part.text.includes(part.item) ? `${part.text} (${part.item})` : part.text}`;

/**
 * @param {object} [options]
 * @param {() => number} [options.now]
 * @param {object|null} [options.saved] - what `toJSON` gave
 */
export function createBoard({ now = Date.now, saved = null } = {}) {
    let projects = [], changes = [], nextPart = 1, nextProject = 1, nextChange = 1;
    const members = new Map(); // bot -> { inGame, awayAt, free, helper, likes, diedAt, bag, used, down, up, chests }, `used`, `down` and `up`: what it used since it was last counted, where it set some of that up, and from where it has something again
    const lastCount = new Map(); // item -> what was in each bag and chest when it was last counted
    let itemNames = [];        // of the game that is played; none known, any name will do
    let offers = [];           // { part (key), to, at }: made and neither taken nor over

    const open = () => projects.filter(project => !project.closedAt);
    const each = () => open().flatMap(project => project.parts.map(part => ({ project, part })));
    function find(id) {
        const found = each().find(({ part }) => part.id === id || part.key === id);
        if (!found) throw new Error(`There is no part #${id} on the list${open().length ? `. Parts there: ${each().map(({ part }) => `#${part.id}`).join(', ')}` : ', which is empty'}`);
        return found;
    }
    const projectOf = id => {
        const found = open().find(project => project.id === id || sameName(project.name, id)) ?? open().find(project => alike(project.name, id) >= SAME_NAME);
        if (!found) throw new Error(`There is no project "${id}" on the list`);
        return found;
    };
    const nothing = () => ({ used: {}, down: {}, up: {} });
    let shared = { written: null, at: -Infinity }; // the goals a bot was last asked to put on the list, and when
    const member = name => {
        if (!members.has(name)) members.set(name, { inGame: false, awayAt: now(), free: false, helper: false, likes: [], diedAt: null, bag: {}, ...nothing(), chests: new Map(), goals: [], goalsAt: 0 });
        return members.get(name);
    };
    /** Writes down a change, for everybody to read once. `by`: who made it, and so knows of it. */
    const tell = (text, by = null) => { changes = [...changes, { id: nextChange++, at: now(), text, by }].slice(-CHANGES_KEPT); };
    const isFinished = project => project.parts.length > 0 && project.parts.every(part => part.state === 'done');

    /** What new parts lack in the eyes of the bot that wrote them (src/agent/projects/amounts.js), or null. */
    const lackingOf = parts => { const lacks = parts.flatMap(({ lacks: what }) => (what ? [short(what, 300)] : [])); return lacks.length ? lacks : null; };
    function readPart({ what, text = what, item = null, count = null, place = null }) {
        const words = short(text);
        if (!words) throw new Error('Each part needs words that say what it is');
        const named = item ? tidyItemName(item) : null;
        if (named && !/^[a-z0-9_]+$/.test(named)) throw new Error(`"${item}" is no item's name`);
        const unknown = named && notAnItem(item, itemNames);
        if (unknown) throw new Error(`"${words}" ${unknown}. Without an item it is not counted, and ticked off by whoever does it`);
        if (count !== null && (!Number.isSafeInteger(count) || count < 1)) throw new Error('A part\'s count is a whole number from 1');
        if (count !== null && !named) throw new Error('A part with a count needs the item that is counted');
        return { text: words, item: named, count: named ? count ?? 1 : null, place: short(place, 80) || null };
    }
    const newPart = given => ({ id: nextPart++, key: randomUUID(), ...readPart(given), state: 'open', who: null, person: false, since: now(), movedAt: now(), had: 0, used: 0, laid: [],
        note: null, given: false, left: [], offered: [], reopened: 0, askedAt: null });

    /** Counts what the bots that work on it carry and the chests they know, as last seen, for every part that is an amount. */
    function count() {
        const counted = projects.flatMap(project => project.parts.map(part => ({ project, part }))).filter(({ project, part }) => part.item && (!project.closedAt || part.kept || part.laid?.length));
        const told = [...members].filter(([, { inGame }]) => inGame), chests = new Map();
        for (const [, known] of members) for (const [key, chest] of known.chests) if (!(chests.get(key)?.at >= chest.at)) chests.set(key, chest);
        for (const item of new Set(counted.map(({ part }) => part.item))) {
            const stores = new Map([...told.map(([name, { bag }]) => [`bag:${name}`, bag[item] ?? 0]), ...[...chests].map(([key, chest]) => [`chest:${key}`, chest.items[item] ?? 0])]);
            const parts = counted.filter(({ part }) => part.item === item).map(({ project, part }) => ({ part,
                reach: new Set(project.team.flatMap(name => [`bag:${name}`, ...[...(members.get(name)?.chests.keys() ?? [])].map(key => `chest:${key}`)])) }));
            const used = [...members].map(([bot, known]) => ({ bot, amount: known.used[item] ?? 0, cells: known.down[item] ?? [] }));
            const up = [...members.values()].flatMap(known => known.up[item] ?? []);
            for (const [part, had] of countParts(parts, stores, lastCount.get(item) ?? new Map(), used, up)) {
                if (had > part.had) part.movedAt = now();
                part.had = had;
            }
            lastCount.set(item, stores);
        }
        for (const [, known] of members) Object.assign(known, nothing());
    }

    /** A part is done: `by` whom, and `how` in words when it was not counted. Answers whether that was the last of its project. */
    function finish(project, part, by, how = '') {
        Object.assign(part, { state: 'done', who: by ?? part.who, note: how || null, since: now(), movedAt: now() });
        if (part.item) part.kept = Math.min(part.had - (part.used ?? 0), stillNeeds(part));
        if (part.item && !how) part.had = Math.max(part.had, part.count);
        offers = offers.filter(offer => offer.part !== part.key);
        tell(`${part.who ?? 'Somebody'} is done with ${partName(part)}${how ? ` (${how})` : ''}.`, by);
        if (!isFinished(project)) return false;
        project.closedAt = now();
        tell(`All of "${project.name}" is done.`, by);
        const done = projects.filter(each => each.closedAt);
        if (done.length > DONE_KEPT) projects = projects.filter(each => each !== done[0]);
        return true;
    }
    /** `passed`: somebody else has it the next moment. */
    function free(part, why, { state = 'open', by = null, left = part.who, passed = false } = {}) {
        if (left && !part.person && !part.left.includes(left)) part.left.push(left);
        Object.assign(part, { state, who: null, person: false, given: false, since: now(), movedAt: now(), note: state === 'stuck' ? short(why) : null, offered: [], reopened: (part.reopened ?? 0) + (passed ? 0 : 1), askedAt: null });
        tell(`${partName(part)} is ${state === 'stuck' ? 'stuck' : 'open again'}: ${short(why)}.`, by);
    }
    function take(project, part, who, { person = false, given = false, by = who } = {}) {
        const before = part.state === 'taken' ? part.who : null;
        Object.assign(part, { state: 'taken', who, person, given, since: now(), movedAt: now(), note: null, askedAt: null, left: part.left.filter(name => name !== who) });
        offers = offers.filter(offer => offer.part !== part.key);
        if (!person && !project.team.includes(who)) project.team.push(who);
        tell(`${who} ${given ? 'was given' : 'has'} ${partName(part)}${before && !sameName(before, who) ? `, in place of ${before}` : ''}.`, by);
        count();
    }

    const board = {
        get projects() { return projects; },
        get changes() { return changes; },
        find: id => find(id),
        project: projectOf,

        /**
         * Writes a project down, or finds it there: written down by another bot that heard the same request, or one of the
         * same name.
         * @param {{name: string, why?: string, parts: object[], asker?: string|null, request?: string|null}} given
         * @param {string} by
         * @returns {{project: object|null, already: boolean, lacking?: string[]}} `lacking`: it is new, and not written down
         *   before its bot was asked about these
         */
        add({ name, why = '', parts, asker = null, request = null }, by) {
            const title = short(name, 80);
            if (!title) throw new Error('A project needs a name');
            if (!Array.isArray(parts) || !parts.length) throw new Error('A project needs at least one part');
            if (parts.length > MOST_PARTS) throw new Error(`A project has at most ${MOST_PARTS} parts`);
            const sameRequest = project => asker && sameName(project.asker, asker) && project.request && request && !sameName(project.by, by)
                && now() - project.at < LIMITS.sameRequest && (project.request === request || alike(project.request, request) >= SAME_NAME);
            const there = projects.find(project => sameRequest(project)) ?? open().find(project => alike(project.name, title) >= SAME_NAME);
            if (there) return { project: there, already: true };
            if (open().length >= MOST_PROJECTS) throw new Error(`The list is full, with ${MOST_PROJECTS} projects. Close one first`);
            const lacking = lackingOf(parts);
            if (lacking) return { project: null, already: false, lacking };
            parts.forEach(readPart); // all of them can be read, before any has its number
            const project = { id: nextProject++, name: title, why: short(why), by, asker: asker ? short(asker, 40) : null, request: request ? short(request, 400) : null,
                at: now(), closedAt: null, team: [], parts: parts.map(newPart) };
            if (!asker) project.news = true;
            projects.push(project);
            tell(`${by} put "${title}" on the list, in ${parts.length} ${parts.length === 1 ? 'part' : 'parts'}.`, by);
            return { project, already: false };
        },
        /** Adds parts to a project. One that is there in much the same words is passed by. */
        extend(id, parts, by) {
            const project = projectOf(id);
            const fresh = parts.filter(given => !project.parts.some(part => alike(part.text, given.what ?? given.text) === 1 && (part.item ?? null) === (given.item ?? null)));
            if (project.parts.length + fresh.length > MOST_PARTS) throw new Error(`A project has at most ${MOST_PARTS} parts`);
            const lacking = lackingOf(fresh);
            if (lacking) return { project, added: [], lacking };
            fresh.forEach(readPart);
            const added = fresh.map(newPart);
            project.parts.push(...added);
            if (added.length) tell(`${by} added to "${project.name}": ${added.map(partName).join(', ')}.`, by);
            return { project, added };
        },
        /**
         * Somebody takes a part. A part another bot has is refused, and so is one a person has; a person takes one from a bot,
         * and `force` (the page) from anybody.
         */
        claim(id, who, { person = false, given = false, force = false, by = who } = {}) {
            const { project, part } = find(id);
            if (part.state === 'done') throw new Error(`${partName(part)} is done already`);
            if (part.state === 'taken' && sameName(part.who, who)) return { project, part, taken: false };
            if (part.state === 'taken' && !force && (part.person || !person)) throw new Error(`${part.who} has ${partName(part)}. ${board.openWords() || 'Nothing else is open.'}`);
            take(project, part, who, { person, given, by });
            return { project, part, taken: true };
        },
        /**
         * A part is done. A bot's word for a part that is counted goes only when the count is there, or with `how`: where the
         * items went.
         * @returns {{project: object, part: object, last: boolean}} `last`: the whole project is done with it
         */
        done(id, by, { how = '', trusted = false } = {}) {
            const { project, part } = find(id);
            if (part.state === 'done') throw new Error(`${partName(part)} is done already`);
            if (!trusted && part.state === 'taken' && !sameName(part.who, by)) throw new Error(`${part.who} has ${partName(part)}, so it is theirs to say`);
            count();
            const words = short(how);
            if (!trusted && part.item && part.had < part.count && !words) throw new Error(`${partName(part)}: ${part.had} of ${part.count} counted so far, with what was used. If some went elsewhere, say so in the note`);
            const last = finish(project, part, part.who ?? by, part.item && part.had >= part.count ? '' : words);
            return { project, part, last };
        },
        /** Gives a part back: open for anyone, or `stuck`, with why. */
        release(id, by, { why = '', stuck = false, trusted = false, passed = false } = {}) {
            const { project, part } = find(id);
            if (part.state === 'done') throw new Error(`${partName(part)} is done already`);
            if (!trusted && !sameName(part.who, by)) throw new Error(part.who ? `${part.who} has ${partName(part)}, not you` : `Nobody has ${partName(part)}`);
            if (part.state !== 'taken') return { project, part };
            free(part, why || `${part.who} gave it back`, { state: stuck ? 'stuck' : 'open', by, passed });
            return { project, part };
        },
        /** Changes a part's words, count or place, or a project's name or reason. */
        edit({ part: partId, project: projectId, ...given }, by) {
            if (partId === undefined) {
                const project = projectOf(projectId);
                if (given.name !== undefined) project.name = short(given.name, 80) || project.name;
                if (given.why !== undefined) project.why = short(given.why);
                tell(`${by} changed "${project.name}".`, by);
                return { project };
            }
            const { project, part } = find(partId), { item } = part;
            Object.assign(part, readPart({ text: part.text, item: part.item, count: part.count, place: part.place, ...given }), { reopened: 0, movedAt: now() });
            if (part.item !== item) Object.assign(part, { used: 0, laid: [] });
            count();
            tell(`${by} changed ${partName(part)}${part.count ? `, ${part.count} in all` : ''}.`, by);
            return { project, part };
        },
        /** Takes a part, or a whole project, off the list: it isn't wanted any more. */
        drop({ part: partId, project: projectId }, by) {
            if (partId === undefined) {
                const project = projectOf(projectId);
                projects = projects.filter(other => other !== project);
                tell(`${by} took "${project.name}" off the list.`, by);
                return { project };
            }
            const { project, part } = find(partId);
            project.parts = project.parts.filter(other => other !== part);
            tell(`${by} took ${partName(part)} off the list.`, by);
            if (!project.parts.length) projects = projects.filter(other => other !== project);
            else if (isFinished(project)) project.closedAt = now();
            return { project, part };
        },
        /** A part got somewhere that nothing counts: a job for it was done, a step ticked off. */
        moved(id, by) {
            const { part } = find(id);
            if (sameName(part.who, by)) part.movedAt = now();
        },

        // ---- who is there ----

        /** A bot is in this world (or, with `inGame` false, no longer). */
        present(name, { inGame = true, ...told } = {}) {
            const known = member(name);
            if (inGame && !board.members().length) resume();
            if (known.inGame && !inGame) known.awayAt = now();
            Object.assign(known, told, { inGame, awayAt: inGame ? null : known.awayAt, free: inGame && known.free });
        },
        members: () => [...members].filter(([, { inGame }]) => inGame).map(([name]) => name),
        /**
         * What a bot tells of itself: whether it has nothing to do, what it carries of the items that are counted, the chests it knows, and what
         * it is after by itself. And since it last told, what it used of those items, in which cells it set some of that up, and from which
         * cells it has something in its bag.
         */
        told(name, { free = false, bag = {}, used = {}, down = {}, up = {}, chests = [], goals = [] }) {
            const known = member(name);
            known.free = known.inGame && free;
            known.bag = bag;
            for (const [item, count] of Object.entries(used)) known.used[item] = (known.used[item] ?? 0) + count;
            for (const [cells, told] of [[known.down, down], [known.up, up]]) for (const [item, more] of Object.entries(told)) cells[item] = [...(cells[item] ?? []), ...more];
            if (JSON.stringify(goals) !== JSON.stringify(known.goals)) Object.assign(known, { goals, goalsAt: now() });
            known.chests = new Map(chests.map(({ key, at, items }) => [key, { at, items }]));
        },
        /** The items of the game that is played, by name, from now on. A part saved with a name that is none of them could never be counted: it is ticked off instead, and its words say how much. */
        playedWith(names) {
            if (!names.length) return;
            itemNames = names;
            for (const { part } of each()) {
                if (!part.item || !notAnItem(part.item, names)) continue;
                const { item, count: amount } = part;
                Object.assign(part, { item: null, count: null, had: 0, used: 0, kept: 0, laid: [], text: `${short(part.text, 250)} (${amount} ${item.replace(/_/g, ' ')})`, movedAt: now() });
                tell(`${partName(part)} is not counted any more: this game has no item "${item}".`);
            }
        },
        died(name) { member(name).diedAt = now(); },
        working(name) { member(name).diedAt = null; },

        /** What a bot could take, in words, for whoever was refused. */
        openWords() {
            const parts = each().filter(({ part }) => part.state === 'open' || part.state === 'stuck').map(({ part }) => partName(part));
            return parts.length ? `Open: ${parts.slice(0, 6).join(', ')}.` : '';
        },

        /**
         * Counts, frees what nobody is at any more, and works out who has to be told something.
         * @returns {{kind: 'offer'|'ask'|'finished'|'share'|'joined', to: string, project: object|null, part: object|null}[]} `offer`: an open part for
         *   a bot with nothing to do; `ask`: a person has had it for long, and `to` is the bot to ask them; `finished`: the count was
         *   the last of a project; `share`: nothing is on the list and several bots are after things of their own, `goals`, which `to`
         *   is asked to look over; `joined`: a bot put something on the list by itself, and `to` has goals of its own that may be
         *   the same. An offer or a question that could not be made is taken back with `unmade`.
         */
        sweep() {
            if (!board.members().length) return []; // as while the server is away: nobody is any slower than the others
            const at = now(), events = [];
            count();
            for (const { project, part } of each()) {
                if (part.state === 'done') continue;
                if (part.item && part.had >= part.count && project.team.length) {
                    const last = finish(project, part, part.who);
                    if (last) events.push({ kind: 'finished', to: messenger(project, part), project, part });
                    continue;
                }
                if (part.state !== 'taken') continue;
                if (part.person) {
                    const to = part.askedAt === null && at - Math.max(part.since, part.movedAt) >= LIMITS.quiet && messenger(project, part);
                    if (to) { part.askedAt = at; events.push({ kind: 'ask', to, project, part }); }
                    continue;
                }
                const holder = members.get(part.who);
                const away = holder ? !holder.inGame && at - Math.max(holder.awayAt, part.since) >= LIMITS.away : at - part.since >= LIMITS.away;
                if (away) free(part, `${part.who} left`);
                else if (holder?.diedAt && at - holder.diedAt >= LIMITS.dead) { holder.diedAt = null; free(part, `${part.who} died and did not take it up again`); }
                else if (at - part.movedAt >= LIMITS.quiet) free(part, `${part.who} got nowhere with it for ${LIMITS.quiet / MINUTE} minutes`);
            }
            offers = offers.filter(offer => at - offer.at < LIMITS.offer && members.get(offer.to)?.inGame);
            for (const { project, part } of each()) {
                if (!['open', 'stuck'].includes(part.state) || at - part.since < LIMITS.settle || offers.some(offer => offer.part === part.key)) continue;
                const to = whoFor(project, part);
                if (!to) continue;
                offers.push({ part: part.key, to, at });
                part.offered.push(to);
                events.push({ kind: 'offer', to, project, part });
            }
            for (const project of projects.filter(({ news }) => news)) {
                delete project.news;
                for (const [name] of withGoals()) if (!sameName(name, project.by)) events.push({ kind: 'joined', to: name, project, part: null });
            }
            const after = withGoals(), written = JSON.stringify(after.map(([name, { goals }]) => [name, goals]));
            if (after.length > 1 && !open().length && written !== shared.written && at - shared.at >= LIMITS.askShare
                && after.every(([, { goalsAt }]) => at - goalsAt >= LIMITS.ownGoals)) {
                shared = { written, at };
                events.push({ kind: 'share', to: after[0][0], project: null, part: null, goals: after.map(([name, { goals }]) => ({ name, goals })) });
            }
            return events;
        },
        /** An offer or a question did not reach its bot: it is made again later. */
        unmade({ kind, to, part }) {
            offers = offers.filter(offer => !(offer.part === part?.key && offer.to === to));
            if (kind === 'offer') part.offered = part.offered.filter(name => name !== to);
            if (kind === 'ask') part.askedAt = null;
            if (kind === 'share') shared = { written: null, at: -Infinity };
        },

        /** What bots and the page are handed. */
        view: () => ({ projects: projects.map(({ request: _request, news: _news, ...project }) => structuredClone({ ...project, parts: project.parts.map(({ laid: _laid, ...part }) => part) })), changes: changes.slice(-10), members: board.members() }),
        toJSON: () => structuredClone({ version: 1, projects, changes: changes.slice(-10), nextPart, nextProject, nextChange }),
    };

    /** The bots with goals of their own, by name. A helper has none: it does what it is told. */
    function withGoals() {
        return [...members].filter(([, { inGame, helper, goals }]) => inGame && !helper && goals.length).sort(([a], [b]) => (a < b ? -1 : 1));
    }

    /** Who tells a person something about a project: the bot that wrote it down, or else one that works on it, or any. */
    function messenger(project, part) {
        const here = name => members.get(name)?.inGame;
        return [part?.person ? null : part?.who, project.by, ...project.team].find(name => name && here(name)) ?? board.members()[0] ?? null;
    }
    /** The bot an open part is offered to next: one with nothing to do that was not offered it and has not given it up, whom it suits best. */
    function whoFor(project, part) {
        const fits = [...members].filter(([name, told]) => told.inGame && told.free && !part.left.includes(name) && !part.offered.includes(name) && !offers.some(offer => offer.to === name)
            && (!told.helper || project.asker));
        const liking = ([, told]) => likedBy(told.likes, `${part.text} ${part.item ?? ''}`);
        const share = ([name]) => project.parts.filter(other => sameName(other.who, name)).length;
        return fits.sort((a, b) => liking(b) - liking(a) || share(a) - share(b) || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null;
    }

    /** Bots are in this world again, after a time in which none was. That time is nobody's fault. */
    function resume() {
        for (const { part } of each()) if (part.state === 'taken') Object.assign(part, { since: now(), movedAt: now() });
    }

    if (saved?.version === 1 && Array.isArray(saved.projects)) {
        projects = saved.projects.filter(project => project?.name && Array.isArray(project.parts));
        ({ nextPart, nextProject, nextChange } = saved);
        resume();
    }
    return board;
}

/** The part of an open project that words are about, when it is one alone; for what people say in chat. */
export function partMeant(parts, words) {
    const scored = parts.map(part => ({ part, score: sharedWords(words, `${part.text} ${(part.item ?? '').replace(/_/g, ' ')}`) })).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score);
    return scored.length && scored[0].score > (scored[1]?.score ?? 0) ? scored[0].part : null;
}
