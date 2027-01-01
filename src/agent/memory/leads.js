// SPDX-License-Identifier: CC0-1.0
// Leads: the places where the bot remembers something, for the answers that name a few of them (commands.js).
//
// What lies together is one place to go to: the ore of a vein, the logs of a wood, a flock, a field. So it is one lead,
// with how many there are, and an answer of a few lines names that many places.
//
// A lead is `{ name, count, x, y, z, distance, lastSeen, from }`: the block of it nearest the bot, or where a flock stood;
// when any of it was last seen (0 when that isn't known); and the trail crumb it was seen from, if one is kept.
import { javaName } from '../edition/java_names.js';
import { herdName, kindOf } from './kinds.js';
import { mobAsked } from '../library/sheep.js';

const VEIN_GAP = 3;      // blocks on each axis between two blocks of one vein: the rock hides the ones between
const FIELD_GAP = 3;     // and between two parts of one field: a ditch of water, a path
const FLOCK = 16;        // blocks: animals this near a flock belong to it
const SAME_LOOK_MS = 60_000; // and were seen with it when it was within this long
const AT_HAND = 12;      // blocks: a flock remembered this near was looked for just now
// Plain blocks are asked for a few at first, and more only while they all lie together: each ask may open a file.
const FIRST_ASKED = 32, MOST_ASKED = 512;

// How often an animal was still about when the bot went back for it, by how long ago it had seen it, and how far the bot
// walks to find another when it was not. Both as counted in plays.
const STILL_ABOUT = [[2 * 60_000, 0.63], [3_600_000, 0.33], [Infinity, 0.24]];
const ANOTHER = 170;

const PLAIN = /^deepslate_/;
const withDeepslate = names => names.flatMap(name => (name.endsWith('_ore') && !PLAIN.test(name) ? [name, `deepslate_${name}`] : [name]));

/** Spots, nearest first, as groups of the ones that lie together, each linked to the next by at most VEIN_GAP. */
function together(spots) {
    const side = n => Math.floor(n / VEIN_GAP);
    const boxes = new Map();   // a box VEIN_GAP wide -> the spots in it that are in no group yet
    const box = (x, y, z) => boxes.get(`${x},${y},${z}`);
    for (const spot of spots) {
        const key = `${side(spot.x)},${side(spot.y)},${side(spot.z)}`;
        if (!boxes.has(key)) boxes.set(key, new Set());
        boxes.get(key).add(spot);
    }
    const groups = [];
    for (const first of spots) {
        if (!box(side(first.x), side(first.y), side(first.z)).delete(first)) continue;
        const group = [first];
        // The group grows as it is gone over: each spot brings in the ones near it.
        for (const { x, y, z } of group) {
            for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
                const others = box(side(x) + dx, side(y) + dy, side(z) + dz);
                for (const other of others ?? []) {
                    if (Math.abs(other.x - x) > VEIN_GAP || Math.abs(other.y - y) > VEIN_GAP || Math.abs(other.z - z) > VEIN_GAP) continue;
                    others.delete(other);
                    group.push(other);
                }
            }
        }
        groups.push(group);
    }
    return groups;
}

/** Blocks, nearest first, as leads, nearest first. Only blocks of one name lie together; an ore's deepslate form is that ore. */
function grouped(spots) {
    const byName = new Map();
    for (const spot of spots) {
        const name = javaName(spot.name).replace(PLAIN, '');
        byName.set(name, [...byName.get(name) ?? [], spot]);
    }
    return [...byName.values()].flatMap(together)
        .map(group => ({ ...group[0], count: group.length, lastSeen: Math.max(...group.map(spot => spot.lastSeen)) }))
        .sort((a, b) => a.distance - b.distance);
}

/**
 * The blocks the bot remembers, by place, nearest first.
 * @param {object} memory - from openMemory
 * @param {{x:number,y:number,z:number}} here - where the bot is
 * @param {{names?: string[], kind?: string}} what - block names, or a kind of thing (kinds.js)
 * @param {object} [options]
 * @param {number} [options.beyond] - only blocks farther off than this
 * @param {number} [options.enough] - how many places are wanted: plain blocks are looked for until there are more
 * @returns {{leads: object[], whole: boolean}} `whole` when these are all there are
 */
export function blockLeads(memory, here, { names = null, kind = null }, { beyond = -1, enough = 5 } = {}) {
    const wanted = names && withDeepslate(names);
    if (kind || wanted.every(kindOf)) {
        const things = memory.things.nearest(wanted, here, { kinds: kind && [kind], limit: Infinity });
        return { leads: grouped(things.filter(thing => thing.distance > beyond)), whole: true };
    }
    for (let most = FIRST_ASKED; ; most *= 4) {
        const cells = memory.cells.nearest(wanted, here, { maxDistance: Infinity, beyond, limit: most });
        const leads = grouped(cells.map(cell => ({ ...cell, lastSeen: memory.cells.lookedAt(cell.x >> 4, cell.y >> 4, cell.z >> 4) })));
        const whole = cells.length < most;
        if (whole || leads.length > enough || most >= MOST_ASKED) return { leads, whole };
    }
}

/** Two counts of wool as one. */
function sumOf(a, b) {
    if (!a || !b) return a ?? b;
    return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map(look => [look, (a[look] ?? 0) + (b[look] ?? 0)]));
}

/** What going to a flock comes to, in blocks: the way there, and the way to another when this one is gone. */
function costOf(herd, t) {
    const [, chance] = STILL_ABOUT.find(([age]) => t - herd.lastSeen <= age);
    return herd.distance + (1 - chance) * ANOTHER;
}

/**
 * Where the bot saw animals of a kind, the ones most worth the walk first. Asked for sheep of one color ("white sheep"), a
 * flock counts as many as are. The lead of a flock has its `wool` too, where the bot made it out.
 */
export function mobLeads(memory, here, words, t) {
    const { kind, wool } = mobAsked(words.toLowerCase());
    const herds = memory.things.herdsNear(here, { kind: herdName(kind), wool, limit: Infinity })
        .filter(herd => herd.distance > AT_HAND).sort((a, b) => costOf(a, t) - costOf(b, t));
    const leads = [];
    for (const herd of herds) {
        const flock = leads.find(lead => Math.hypot(lead.x - herd.x, lead.y - herd.y, lead.z - herd.z) <= FLOCK);
        if (!flock) { leads.push({ ...herd, name: herd.kind }); continue; }
        if (Math.abs(flock.lastSeen - herd.lastSeen) > SAME_LOOK_MS) continue;
        flock.count += herd.count;
        flock.wool = sumOf(flock.wool, herd.wool);
    }
    return leads;
}

const AXES = ['x', 'y', 'z'];
const eachAxis = value => Object.fromEntries(AXES.map(axis => [axis, value(axis)]));

/**
 * Where the bot saw crops, a field at a time, nearest first. Each lead is the plant's spot nearest the bot, with how many
 * there were as `count`. A field is remembered in parts, by the 16-block cubes it lies across, and here they are one.
 * @param {string[]|null} crops - the plants' block names, as either edition has them; or any
 * @param {object} [options]
 * @param {boolean} [options.ripe] - only the ripe ones
 * @param {number} [options.beyond] - only fields farther off than this
 * @param {(plant: {x, y, z, name}) => boolean} [options.mayPick] - whether the bot may pick a plant, asked of one of each part
 */
export function cropLeads(memory, here, crops, { ripe = false, beyond = -1, mayPick = () => true } = {}) {
    const wanted = crops && new Set(crops.map(javaName));
    const plantIn = ({ crop, min }) => memory.cells.nearest([crop], min, { limit: 1 })[0] ?? { ...min, name: crop };
    const apart = (a, b) => Math.max(...AXES.map(axis => Math.max(a.min[axis] - b.max[axis], b.min[axis] - a.max[axis])));
    let fields = [];
    for (const seen of memory.things.fieldsNear(here, { limit: Infinity })) {
        const { crop, min, max, lastSeen, from } = seen, count = ripe ? seen.ripe : seen.count;
        if (!count || !min || (wanted && !wanted.has(javaName(crop))) || !mayPick(plantIn(seen))) continue;
        const part = { name: crop, count, min, max, lastSeen, from };
        const joined = fields.filter(field => field.name === crop && apart(field, part) <= FIELD_GAP);
        fields = [...fields.filter(field => !joined.includes(field)), joined.reduce((whole, field) => ({ ...field, count: whole.count + field.count,
            min: eachAxis(axis => Math.min(whole.min[axis], field.min[axis])), max: eachAxis(axis => Math.max(whole.max[axis], field.max[axis])),
            lastSeen: Math.max(whole.lastSeen, field.lastSeen) }), part)];
    }
    return fields.map(field => {
        const spot = eachAxis(axis => Math.min(Math.max(Math.floor(here[axis]), field.min[axis]), field.max[axis]));
        return { ...field, ...spot, distance: Math.hypot(...AXES.map(axis => spot[axis] + 0.5 - here[axis])) };
    }).filter(field => field.distance > beyond).sort((a, b) => a.distance - b.distance);
}

/** The containers the bot saw any of these items in, nearest first, each with how many of them as `items`, seen at `lastSeen`. */
export function holderLeads(memory, here, items) {
    const holders = new Map();
    for (const item of items) {
        for (const hit of memory.things.findItem(item, here, { limit: Infinity })) {
            if (!hit.items[item]) continue;   // it also answers for names this one is only part of
            const key = `${hit.x},${hit.y},${hit.z}`;
            if (!holders.has(key)) holders.set(key, { ...hit, items: {}, lastSeen: hit.lookedAt });
            holders.get(key).items[item] = hit.items[item];
        }
    }
    return [...holders.values()].sort((a, b) => a.distance - b.distance);
}
