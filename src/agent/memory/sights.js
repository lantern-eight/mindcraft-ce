// SPDX-License-Identifier: CC0-1.0
// Sights: what has come into the bot's view that a player would remark on, for its models to hear of in passing (news.js).
//
// The recorder hands over each block the bot sees for the first time. What lies together is one sight, by the kinds of
// sight_kinds.js: a vein, a lava lake, a village. It is told once, a moment after the first of it came into view, as it then
// stands; more of it coming into view later is no news. Nor is what memory already holds some of, so what was told
// yesterday is not told again after a restart. A house the bot knew is told of once more when it turns out to stand in a village. The bot's own blocks are none, and neither is what someone has put up since
// it last looked: that is a change (changes.js). What an answer names is no news any more to the one who reads that answer.
//
// Only what was in view is told, and only what it is, how many and where.
import { boxOf, gapTo, growBox, middleOf } from './boxes.js';
import { AIR, OWN_BLOCK_TAGS } from './cells.js';
import { CAVE, SIGHT_KINDS, SITE, VILLAGE } from './sight_kinds.js';
import { isVillage } from './villages.js';
import { javaName } from '../edition/java_names.js';
import { whereWithHeight } from '../library/where.js';

const WAIT = 2000;       // ms: what comes into view in one look round is told of together
const MOST_GROUPS = 64;  // sights of one kind kept apart: past that the one seen longest ago is let go, and memory has it
const MOST_CELLS = 256;  // blocks of one sight kept by place: past that they are only counted
const NAMES_TOLD = 4;    // of a mixed sight, how many names are told
const KNOWN = 'known';   // what a sight is told as that the bot knew before

const distanceTo = (here, cell) => Math.hypot(cell.x + 0.5 - here.x, cell.y + 0.5 - here.y, cell.z + 0.5 - here.z);
const isOf = ({ of }, name) => (of instanceof RegExp ? of.test(name) : typeof of === 'function' ? of(name) : of.includes(name));
/** An ore's name without what rock it is in. */
const plain = name => name.replace(/^deepslate_/, '');

/** "4 chest, 2 furnace, red_bed": what a sight is made of, the most first. */
function listed(places) {
    const counts = new Map();
    for (const { cells, more } of places) {
        for (const { name } of cells) counts.set(plain(name), (counts.get(plain(name)) ?? 0) + 1);
        if (more) counts.set(plain(cells[0].name), counts.get(plain(cells[0].name)) + more);
    }
    const names = [...counts].sort((a, b) => b[1] - a[1]).map(([name, n]) => (n > 1 ? `${n} ${name}` : name));
    return names.slice(0, NAMES_TOLD).join(', ') + (names.length > NAMES_TOLD ? ` and ${names.length - NAMES_TOLD} other kinds` : '');
}

/**
 * The line of NEWS (src/agent/turn/points.js) that tells of a kind: of all its sights at once, with where the nearest is.
 * @returns {(sights: {now: () => ({cells: object[], more: number, down?: boolean}|null)}[], here: {x, y, z}) => ({text, distance}|null)}
 */
const lineOf = kind => (sights, here) => {
    const places = sights.map(sight => sight.now()).filter(Boolean);
    const nearest = places.map(place => ({ ...place, at: place.cells.reduce((a, b) => (distanceTo(here, b) < distanceTo(here, a) ? b : a)) }))
        .sort((a, b) => distanceTo(here, a.at) - distanceTo(here, b.at))[0];
    if (!nearest) return null;
    const blocks = places.reduce((n, { cells, more }) => n + cells.length + more, 0), many = places.length > 1;
    const what = kind.words?.(blocks, places.length, nearest) ?? `${listed(places)}${many ? ` in ${places.length} places` : ''}`;
    const { x, y, z } = nearest.at;
    return { distance: distanceTo(here, nearest.at), text: `You came across ${what}${many ? ', the nearest' : ''} at ${x}, ${y}, ${z}: ${whereWithHeight(here, middleOf(nearest.at))}.` };
};
const LINES = new Map([...SIGHT_KINDS, VILLAGE, CAVE].map(kind => [kind, lineOf(kind)]));

/**
 * @param {object} memory - from openMemory
 * @param {{now?: () => number}} [options]
 */
export function createSights(memory, { now = Date.now } = {}) {
    const { cells } = memory;
    const kinds = new Map();    // block name -> its kind, or null
    const groups = new Map();   // kind -> its sights, the one seen last at the end
    let closed = false;

    function kindFor(name) {
        if (!kinds.has(name)) kinds.set(name, name === AIR ? null : SIGHT_KINDS.find(kind => isOf(kind, plain(javaName(name)))) ?? null);
        return kinds.get(name);
    }
    const isOwn = ({ x, y, z }) => OWN_BLOCK_TAGS.has(cells.tagOf(x, y, z));

    /** Whether memory holds more of the kind this near a cell, which the bot then saw before this sight began. */
    function isKnown(kind, cell) {
        const names = [...cells.namesWithin(cell, kind.gap)].filter(name => kindFor(name) === kind);
        return cells.nearest(names, middleOf(cell), { maxDistance: kind.gap, beyond: 0.5, limit: 32 }).some(other => !isOwn(other));
    }

    /** One sight takes in another that it has grown up to. */
    function join(group, other) {
        growBox(group, other);
        for (const cell of other.cells) if (group.cells.length < MOST_CELLS) group.cells.push(cell); else group.more++;
        group.more += other.more;
        group.toldAs ??= other.toldAs;
        group.since = Math.min(group.since, other.since);
        group.last = Math.max(group.last, other.last);
        group.grown = true;
    }

    /** A sight of one cell, as it begins. */
    const begun = (kind, cell, about = {}) => ({ kind, ...boxOf(cell), cells: [cell], more: 0, about, since: now(), last: now(), toldAs: null, grown: true });
    const keep = (kind, all) => groups.set(kind, all.slice(-MOST_GROUPS));

    /** What is left of a sight, or null. */
    function standing({ kind, cells: seen, more, about }) {
        if (!kind.of) return { cells: seen, more, ...about }; // found by more than its blocks (`add`)
        const left = seen.filter(({ x, y, z }) => kindFor(cells.read(x, y, z) ?? AIR) === kind);
        return left.length ? { cells: left, more } : null;
    }

    const isFramedByBot = ({ min, max }) => {
        for (let x = min.x - 1; x <= max.x + 1; x++) for (let y = min.y - 1; y <= max.y + 1; y++) for (let z = min.z - 1; z <= max.z + 1; z++)
            if (isOwn({ x, y, z })) return true;
        return false;
    };

    /** Whether a place the bot knew before is a village by what it has seen there since, and was none without that. */
    function isVillageSince({ cells: seen }) {
        const place = memory.places.at(middleOf(seen[0]), { raw: true });
        return Boolean(place) && isVillage(memory, place) && !isVillage(memory, place, seen);
    }

    /** What a sight is by now: its kind, a VILLAGE, or still what the bot knew before. */
    function whatNow(group) {
        const isKnownOne = group.toldAs === KNOWN;
        if (group.kind === SITE && (isKnownOne ? isVillageSince(group) : isVillage(memory, group))) return VILLAGE;
        return isKnownOne ? KNOWN : group.kind;
    }

    /** The note of a sight that has something to tell by now, or null. */
    function noteOf(group, t) {
        if (!group.grown || group.toldAs === VILLAGE) return null;
        const as = whatNow(group);
        if (as === KNOWN) return null;
        const { wait = WAIT, most = wait } = as;
        const said = group.said?.as === as ? group.said.text : null;
        if (!said && t - group.last < wait && t - group.since < most) return null;
        group.grown = false;
        if (group.toldAs === as) return null;
        group.toldAs = as;
        if (group.kind.framed && isFramedByBot(group)) return null;
        // A reader who hears of it later hears how it stands then, and of a village no more that it is a few houses.
        group.note = { what: { now: () => (closed || group.toldAs !== as ? null : standing(group)) }, line: LINES.get(as), said,
            rarity: typeof as.rarity === 'function' ? as.rarity(group.cells.map(({ name }) => javaName(name))) : as.rarity, name: as.name ?? plain(group.cells[0].name) };
        return group.note;
    }

    return {
        /** The bot sees this block for the first time. */
        saw(x, y, z, name) {
            const kind = kindFor(name), cell = { x, y, z, name };
            if (!kind || isOwn(cell)) return;
            const all = groups.get(kind) ?? [], near = all.filter(group => gapTo(group, cell) <= kind.gap);
            const fresh = begun(kind, cell);
            if (!near.length && isKnown(kind, cell)) fresh.toldAs = KNOWN;
            const group = near[0] ?? fresh;
            for (const other of near.length ? [...near.slice(1), fresh] : []) join(group, other);
            keep(kind, [...all.filter(other => !near.includes(other)), group]);
        },

        /** Something found at a cell by more than the blocks it is made of (CAVE), with what there is to say `about` it. */
        add(kind, cell, about = {}) { keep(kind, [...groups.get(kind) ?? [], begun(kind, cell, about)]); },

        /**
         * An answer tells of what stands at these spots. Who reads that answer is not told of them in passing as well, and who
         * doesn't hears of them as of any other sight. They wait for nothing more to come into view: they have been told of.
         * @param {string} text - the line of the answer that does
         * @param {{x: number, y: number, z: number, name?: string, as?: object}[]} spots - `as` for what is more than its block: VILLAGE, CAVE
         */
        answered(text, spots) {
            for (const spot of spots) {
                const as = spot.as ?? kindFor(spot.name), kind = as === VILLAGE ? SITE : as;
                const group = isOwn(spot) ? null : groups.get(kind)?.find(other => gapTo(other, spot) <= (kind.gap ?? 0));
                if (!group) continue;
                group.said = { as, text };
                if (group.note && group.toldAs === as) group.note.said = text; // another reader was told a moment ago
            }
        },

        /** The notes that have come up since this was last asked, for NEWS. Each is handed out once. */
        fresh() {
            const t = now();
            return [...groups.values()].flat().map(group => noteOf(group, t)).filter(Boolean);
        },

        /** The bot has left this world: what is still untold of it is no news where it is now. */
        close() { closed = true; },
    };
}
