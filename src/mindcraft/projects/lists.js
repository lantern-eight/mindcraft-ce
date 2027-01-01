// SPDX-License-Identifier: CC0-1.0
// The shared project lists of this MindServer, one for each world its bots are in: who is there, what goes between them
// and the list (board.js), what is kept on disk, and what the page may change. The rules are the board's.
import path from 'node:path';
import { createBoard } from './board.js';
import { heard } from './people.js';
import { readJsonFile, scopeDir, writeFileAtomic } from '../../agent/scope/files.js';

const SWEEP_MS = 5000, SAVE_MS = 1000, ACK_MS = 3000;
const SAME_LINE_MS = 5000; // every bot near a person tells of the same line
const MOST_ITEMS = 10_000;
const MOST_CELLS = 256; // of one item, told at a time
const PAGE = 'The owner';  // whom the bots read a change made on the page as made by

const text = (value, length = 300) => (typeof value === 'string' ? value.slice(0, length) : '');
const record = value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});

/**
 * @param {object} options
 * @param {(name: string) => object|null} options.socketOf - a bot's socket while it is in the game
 * @param {(lists: object[]) => void} [options.onChange] - told every list when one changed, for the pages
 * @param {() => string|null} [options.dir] - the folder the lists are kept in; null keeps nothing
 */
export function createProjectLists({ socketOf, onChange = () => {}, dir = () => null, now = Date.now, sweepMs = SWEEP_MS, saveMs = SAVE_MS, ackMs = ACK_MS }) {
    const boards = new Map();  // world -> { board, shown, saved, saving, read }
    const homes = new Map();   // bot -> world
    const played = new Map();  // world -> the names of the items there, as its bots know them
    const lines = [];          // what people said lately: { from, text, at }
    let sweeping = null;
    let from_session = false;  // a session was loaded: its lists are all there is, whatever is on disk

    const fileOf = world => (dir() ? `${scopeDir(dir(), world)}.json` : null);
    function save(world) {
        const kept = boards.get(world);
        if (kept.saving || !dir() || JSON.stringify(kept.board) === kept.saved) return;
        kept.saving = setTimeout(() => write(world), saveMs);
        kept.saving.unref?.();
    }
    function write(world) {
        const kept = boards.get(world), file = fileOf(world);
        clearTimeout(kept.saving);
        Object.assign(kept, { saving: null, saved: JSON.stringify(kept.board) });
        if (!file) return;
        try { writeFileAtomic(file, JSON.stringify({ world, ...kept.board.toJSON() })); } catch (error) { console.error(`Could not save the project list: ${error.message}`); }
    }
    const open = (world, saved = null) => {
        clearTimeout(boards.get(world)?.saving);
        const board = createBoard({ now, saved });
        board.playedWith(played.get(world) ?? []);
        // `shown` and `saved`: how it read when it was last handed out, and last written; `read`: what is on disk was looked at
        boards.set(world, { board, shown: null, saved: JSON.stringify(board), saving: null, read: saved !== null });
        return boards.get(world).board;
    };
    const homeOf = name => {
        const kept = boards.get(homes.get(name));
        if (!kept) throw new Error(`${name} is not on a project list`);
        return kept.board;
    };

    /** Hands a world's list to its bots and the pages, when it reads otherwise than the last time. */
    function show(world) {
        const kept = boards.get(world), view = kept.board.view(), written = JSON.stringify(view);
        if (kept.shown === written) return;
        kept.shown = written;
        save(world);
        for (const name of view.members) socketOf(name)?.emit('projects', view);
        onChange(lists.views());
    }

    /** Tells one bot something it answers; an offer or a question it didn't take is made again later. */
    function deliver(world, event) {
        const { board } = boards.get(world), socket = socketOf(event.to);
        const say = { kind: event.kind, project: event.project?.id ?? null, part: event.part?.id ?? null, ...(event.goals ? { goals: event.goals } : {}) };
        if (event.kind === 'finished') { socket?.emit('projects-tell', { ...say, name: event.project.name, asker: event.project.asker }, () => {}); return; }
        if (!socket) { board.unmade(event); return; }
        socket.timeout(ackMs).emit('projects-tell', say, (error, taken) => { if ((error || !taken) && boards.get(world)?.board === board) board.unmade(event); });
    }

    function sweep() {
        for (const [world, { board }] of boards) {
            const there = new Set(board.members());
            for (const name of there) if (!socketOf(name)) board.present(name, { inGame: false });
            if (!board.members().length) continue; // nobody is there to do anything
            for (const event of board.sweep()) deliver(world, event);
            show(world);
        }
    }

    /** What a bot, a person or the page does to a list. `trusted`: the page, which may do anything. */
    function act(board, given, by, trusted = false) {
        const { op, part, note = '', who = null } = record(given);
        const bot = who && (board.members().includes(who) || homes.has(who));
        const give = (id, name) => board.claim(id, name, { person: !(board.members().includes(name) || homes.has(name)), given: name !== by, force: trusted, by }).part;
        switch (op) {
            case 'add': {
                const { project, already, lacking } = board.add({ ...record(given.project), asker: text(given.project?.asker, 40) || null }, by);
                if (lacking) return { lacking };
                if (already) return { project: project.id, already: true };
                project.parts.forEach((made, n) => { const name = text(given.project.parts[n]?.who, 40); if (name) give(made.key, name); });
                return { project: project.id, already: false };
            }
            case 'extend': {
                const { project, added, lacking } = board.extend(given.project, Array.isArray(given.parts) ? given.parts : [], by);
                if (lacking) return { lacking };
                for (const made of added) { const name = text(given.parts.find(({ what }) => what === made.text)?.who, 40); if (name) give(made.key, name); }
                return { project: project.id, added: added.map(({ id }) => id) };
            }
            case 'take': return { part: board.claim(part, by).part };
            case 'give': {
                if (!text(who)) throw new Error('Name who is to have the part');
                if (!trusted && bot && who !== by) {
                    const { part: known } = board.find(part);
                    if (known.state === 'taken' && known.who !== by) throw new Error(`${known.who} has #${known.id}`);
                    if (known.state === 'taken') board.release(part, by, { why: `${by} leaves it to ${who}`, passed: true });
                }
                return { part: give(part, who) };
            }
            case 'done': {
                const { project, part: made, last } = board.done(part, by, { how: text(note), trusted });
                return { part: made, last, name: project.name, asker: project.asker };
            }
            // a person who is not at the page: a bot passes on what they said of their own part
            case 'person-done': case 'person-gives': {
                const { part: theirs } = board.find(part);
                if (!theirs.person) throw new Error(`#${theirs.id} is not with a person`);
                if (op === 'person-gives') return { part: board.release(part, theirs.who, { why: text(note) || `${theirs.who} leaves it to the others` }).part };
                return board.done(part, theirs.who, { trusted: true, how: text(note) });
            }
            case 'free': return { part: board.release(part, by, { why: text(note), trusted }).part };
            case 'stuck': return { part: board.release(part, by, { why: text(note) || 'it said no more', stuck: true }).part };
            case 'moved': board.moved(part, by); return {};
            case 'edit': return board.edit({ ...record(given.changes), ...(part !== undefined ? { part } : { project: given.project }) }, by);
            case 'drop': return board.drop({ part, project: given.project }, by);
            default: throw new Error(`A project list knows no "${op}"`);
        }
    }

    const lists = {
        /**
         * A bot came into a world. With `remembers` it brings back the list that was saved there; the first one in without it
         * begins a new one.
         * @returns {object} the list
         */
        join(name, given) {
            const { world, remembers = false, likes = [], helper = false, items = [] } = record(given);
            if (!text(world)) throw new Error('A project list belongs to a world');
            const before = homes.get(name);
            if (before && before !== world) { boards.get(before)?.board.present(name, { inGame: false }); homes.delete(name); }
            const alone = !boards.get(world)?.board.members().some(other => other !== name && socketOf(other));
            const held = boards.get(world)?.board;
            if (!held || (alone && !remembers && !held.members().includes(name))) open(world);
            if (remembers && !from_session && !boards.get(world).board.projects.length && !boards.get(world).read && fileOf(world))
                open(world, readJsonFile(fileOf(world), { check: data => (data?.world === world && Array.isArray(data.projects) ? null : 'it is no project list of this world') }));
            if (remembers) boards.get(world).read = true;
            homes.set(name, world);
            boards.get(world).board.present(name, { likes: Array.isArray(likes) ? likes.filter(like => typeof like === 'string').slice(0, 20) : [], helper: helper === true });
            if (Array.isArray(items)) played.set(world, items.filter(item => typeof item === 'string' && item.length <= 80).slice(0, MOST_ITEMS));
            boards.get(world).board.playedWith(played.get(world) ?? []);
            sweeping ??= setInterval(sweep, sweepMs);
            sweeping.unref?.();
            boards.get(world).shown = null;
            show(world);
            return boards.get(world).board.view();
        },
        /** A bot is no longer in the game, or no longer keeps to the list. */
        leave(name, { forget = false } = {}) {
            const world = homes.get(name);
            if (!world) return;
            boards.get(world)?.board.present(name, { inGame: false });
            if (forget) homes.delete(name);
            if (boards.has(world)) show(world);
        },
        /** What a bot does to its list. @returns {object} what came of it; throws with why it can't be */
        act(name, given) {
            const board = homeOf(name), answer = act(board, given, name);
            show(homes.get(name));
            return structuredClone(answer);
        },
        /** What a bot tells of itself: see board.told; `died` once after a death, `working` while it has a job. */
        told(name, given) {
            const board = homeOf(name), { free, bag, used, down, up, chests, goals, died, working } = record(given);
            const counts = items => Object.fromEntries(Object.entries(record(items)).filter(([, count]) => Number.isFinite(count) && count > 0));
            const cells = items => Object.fromEntries(Object.entries(record(items)).map(([item, those]) => [item, (Array.isArray(those) ? those : []).filter(cell => cell && text(cell, 80) === cell).slice(0, MOST_CELLS)]));
            board.told(name, { down: cells(down), up: cells(up), goals: (Array.isArray(goals) ? goals : []).slice(0, 4).map(goal => text(goal, 160)).filter(Boolean), free: free === true, bag: counts(bag), used: counts(used), chests: (Array.isArray(chests) ? chests : []).filter(chest => typeof chest?.key === 'string').map(({ key, at, items }) => ({ key, at: Number(at) || 0, items: counts(items) })) });
            if (died) board.died(name);
            if (working) board.working(name);
        },
        /** A bot heard a person say something. The same line from several bots counts once. */
        heard(name, given) {
            const board = homeOf(name), from = text(record(given).from, 40), said = text(record(given).text, 400), at = now();
            if (!from || !said || homes.has(from)) return;
            while (lines.length && at - lines[0].at >= SAME_LINE_MS) lines.shift();
            if (lines.some(line => line.from === from && line.text === said)) return;
            lines.push({ from, text: said, at });
            const changed = heard(board, from, said);
            for (const { last, project, part } of changed) if (last) deliver(homes.get(name), { kind: 'finished', to: name, project, part });
            if (changed.length) show(homes.get(name));
        },
        /** What the page changes in the list of a world. */
        page(world, given) {
            const kept = boards.get(world);
            if (!kept) throw new Error('There is no project list for that world');
            act(kept.board, given, PAGE, true);
            show(world);
        },
        sweep,
        /** Every list there is something of: { world, projects, changes, members }. */
        views: () => [...boards].map(([world, { board }]) => ({ world, ...board.view() })).filter(({ members, projects }) => members.length || projects.length),
        /** The lists for a session's save, by world, and back. */
        toJSON: () => Object.fromEntries([...boards].filter(([, { board }]) => board.projects.length).map(([world, { board }]) => [world, board.toJSON()])),
        restore(saved) {
            lists.clear();
            from_session = true;
            for (const [world, list] of Object.entries(record(saved))) { open(world, list); write(world); }
            onChange(lists.views());
        },
        /** Takes every list away, and what was kept of them. */
        clear() {
            from_session = false;
            for (const world of boards.keys()) { open(world); write(world); }
            boards.clear(); homes.clear(); lines.length = 0;
            onChange([]);
        },
        /** Writes what is not on disk yet, and stops. */
        close() {
            from_session = false;
            clearInterval(sweeping);
            sweeping = null;
            for (const [world, { saving }] of boards) if (saving) write(world);
            boards.clear(); homes.clear(); lines.length = 0;
        },
    };
    return lists;
}

/**
 * Takes the requests about the lists from one connection.
 * @param {object} socket
 * @param {object} lists - createProjectLists'
 * @param {{botOf: () => string|null, mayControl: (callback: Function) => boolean}} who - which bot is at the other end, and
 *   whether it is a page that may change things (which answers the callback itself when not)
 */
export function serveProjects(socket, lists, { botOf, mayControl }) {
    const answer = (callback, work) => {
        let answered;
        try { answered = work() ?? {}; } catch (error) { answered = { error: error.message }; }
        if (typeof callback === 'function') callback(answered);
    };
    for (const [event, does] of [['projects-join', 'join'], ['projects-do', 'act'], ['projects-told', 'told'], ['projects-heard', 'heard'], ['projects-leave', 'leave']]) {
        socket.on(event, (given, callback) => {
            const name = botOf();
            if (name) answer(callback, () => lists[does](name, given ?? {}));
        });
    }
    socket.on('get-projects', callback => { if (mayControl(callback)) answer(callback, () => ({ lists: lists.views() })); });
    socket.on('change-projects', (world, given, callback) => { if (mayControl(callback)) answer(callback, () => { lists.page(world, given); return { success: true }; }); });
}
