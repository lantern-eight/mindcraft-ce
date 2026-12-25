// SPDX-License-Identifier: CC0-1.0
// Protected areas a player marks in the game.
//
// The settings can name places where nothing is broken, natural or not (protect.js). That takes whoever runs
// the bot, a file and a restart. A player standing in their garden has none of those, so they say it in chat:
//   - `!protectArea <name> <radius>`: a circle round where the bot stands, from the bottom of the world to the top;
//   - `!protectArea <name> <x> <z> <radius>`: a circle round a spot on the map;
//   - `!protectArea <name> <x1> <y1> <z1> <x2> <y2> <z2>`: a box, by two corners;
//   - `!unprotectArea <name>`, and `!protectedAreas` to hear them.
// Only a player can say these, by typing them themselves (player_words.js): they are read from the player's own
// message before any model sees it, and are no command the model has. An area is changed or taken away only
// by the player who marked it, so one player can't open another's garden to the bot. Areas from the settings
// are not changed from the chat at all.
//
// The areas are kept per world and dimension, in a file under the bot's folder, so they hold after a restart.
// Routes pay a small price to go into a protected area (library/route_search.js): the bot walks round a garden
// when the way round is short, and still crosses it when there is no other way or its goal is inside.
import path from 'node:path';
import { listenToPlayers, WHO_ARE_YOU } from './player_words.js';
import { compileArea } from './protect.js';
import { addPlaceCosts } from '../library/route_search.js';
import { readJsonFile, scopeDir, writeJsonFile } from '../scope/files.js';

/** What a step into a protected area adds to a route: the way round is taken when it is under this many blocks longer. */
export const AREA_PRICE = 16;
const MAX_AREAS = 32;    // areas marked in one world and dimension
const MAX_RADIUS = 256;
const MAX_SIDE = 512;    // a side of a box, in blocks
const MAX_NAME = 40;
const FILE = 'areas.json';
const VERSION = 1;

const ADD = /^\s*!?protectArea\b/i, REMOVE = /^\s*!?unprotectArea\b/i, LIST = /^\s*!?protectedAreas\b/i;
const NUMBER = /^-?\d+(?:\.\d+)?$/;
const HOW = 'Say it as !protectArea <name> <radius> for a circle round where I stand, !protectArea <name> <x> <z> <radius> '
    + 'for a circle round a spot, or !protectArea <name> <x1> <y1> <z1> <x2> <y2> <z2> for a box. '
    + 'A name that ends in a number goes in quotes: !protectArea "Plot 1" 12.';

/** A name as a player wrote it: in quotes, or every word up to the numbers. */
function readName(words) {
    const text = words.join(' ').trim();
    const quoted = /^["'“”](.*)["'“”]$/.exec(text);
    return (quoted ? quoted[1] : text).trim().slice(0, MAX_NAME);
}

/**
 * Reads one of the area words out of a player's message.
 * @param {string} message
 * @returns {null|{error: string}|{add: object}|{remove: string}|{list: true}} null when the message is none of
 *   them; `error` when it is one that can't be used, said back to the player. `add` is an area as the settings
 *   write one (a name, and either `min` and `max` or `x`, `z` and `radius`), or with `here: true` and a
 *   radius alone for a circle round where the bot stands
 */
export function parseAreaWord(message) {
    const text = String(message ?? '');
    if (LIST.test(text)) return { list: true };
    if (REMOVE.test(text)) {
        const name = readName(text.replace(REMOVE, '').replace(/[,()[\]]/g, ' ').trim().split(/\s+/));
        return name ? { remove: name } : { error: 'Say which: !unprotectArea <name>. !protectedAreas lists them.' };
    }
    if (!ADD.test(text)) return null;
    // The numbers are the words at the end; the name is everything before them. A name ending in a number can't
    // be told from them, so it goes in quotes, which stop the numbers at the closing quote.
    const words = text.replace(ADD, '').replace(/[,()[\]]/g, ' ').trim().split(/\s+/).filter(Boolean);
    let split = words.length;
    while (split > 0 && NUMBER.test(words[split - 1])) split--;
    const name = readName(words.slice(0, split));
    const numbers = words.slice(split).map(word => Math.floor(Number(word)));
    if (!name || ![1, 3, 6].includes(numbers.length)) return { error: HOW };
    if (numbers.length === 6) {
        const [x1, y1, z1, x2, y2, z2] = numbers;
        const min = { x: Math.min(x1, x2), y: Math.min(y1, y2), z: Math.min(z1, z2) };
        const max = { x: Math.max(x1, x2), y: Math.max(y1, y2), z: Math.max(z1, z2) };
        const widest = Math.max(max.x - min.x, max.y - min.y, max.z - min.z) + 1;
        if (widest > MAX_SIDE) return { error: `That box is ${widest} blocks across. A protected area is at most ${MAX_SIDE} blocks a side: give a smaller one.` };
        return { add: { name, min, max } };
    }
    const radius = numbers.at(-1);
    if (radius < 1 || radius > MAX_RADIUS) return { error: `A protected area takes a radius of 1 to ${MAX_RADIUS} blocks.` };
    return numbers.length === 1 ? { add: { name, radius, here: true } } : { add: { name, x: numbers[0], z: numbers[1], radius } };
}

const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
/** An area as it is written down: its name, its shape, and who marked it. */
const written = (area, by) => ({
    name: area.name,
    ...(area.min ? { min: { ...area.min }, max: { ...area.max } } : { x: area.x, z: area.z, radius: area.radius }),
    by: by ?? null,
});

/**
 * The areas players marked in one world and dimension, kept in a file.
 * @param {string} baseDir - the folder holding every scope's folder
 * @param {object} options
 * @param {string} options.scope - which world and dimension, from `scopeOf` in scope/scope.js
 * @param {(note: string) => void} [options.warn]
 * @returns {{scope: string, list: () => object[], named: (name: string) => object|null,
 *   add: (area: object, options?: {by?: string|null}) => ({replaced: boolean}|{error: string}),
 *   remove: (name: string) => boolean, compiled: () => object[], save: () => void}}
 */
export function loadAreaBook(baseDir, { scope, warn = console.warn }) {
    const file = path.join(scopeDir(baseDir, scope), FILE);
    const data = readJsonFile(file, { warn, check: d => (Array.isArray(d?.areas) ? null : 'no list of areas in it') });
    let areas = (data?.areas ?? []).filter(area => compileArea(area)).slice(0, MAX_AREAS).map(area => written(area, area.by));
    let compiled = null;
    const indexOf = name => areas.findIndex(area => same(area.name, name));
    return {
        scope,
        list: () => areas.map(area => ({ ...area })),
        named: name => { const found = areas[indexOf(name)]; return found ? { ...found } : null; },
        /** Marks an area, in the place of one of the same name when there is one. */
        add(area, { by = null } = {}) {
            if (!compileArea(area)) return { error: 'That is no area: it needs two corners, or a middle and a radius.' };
            const at = indexOf(area.name);
            if (at < 0 && areas.length >= MAX_AREAS) return { error: `There are ${MAX_AREAS} protected areas here already: take one away first with !unprotectArea <name>.` };
            if (at < 0) areas.push(written(area, by));
            else areas[at] = written(area, by);
            compiled = null;
            return { replaced: at >= 0 };
        },
        remove(name) {
            const at = indexOf(name);
            if (at < 0) return false;
            areas.splice(at, 1);
            compiled = null;
            return true;
        },
        /** The areas as the rule reads them (protect.js's compileArea), worked out once per change. */
        compiled: () => (compiled ??= areas.map(compileArea)),
        save() { writeJsonFile(file, () => ({ version: VERSION, scope, areas })); },
    };
}

/**
 * What protected areas cost a route (library/route_search.js): the same price everywhere inside one, so a route
 * pays once for going in and nothing for moving about or leaving.
 * @param {() => object[]} areas - the areas now, from compileArea
 * @param {() => string} dimension - the dimension the bot is in
 * @returns {{priceAt: (x: number, y: number, z: number) => number}}
 */
export function areaPrices(areas, dimension) {
    return {
        priceAt(x, y, z) {
            const list = areas();
            if (list.length === 0) return 0;
            const here = String(dimension() ?? '').replace('minecraft:', '');
            const cell = { x, y, z };
            for (const area of list) if ((!area.dimension || area.dimension === here) && area.contains(cell)) return AREA_PRICE;
            return 0;
        },
    };
}

const whereText = area => (area.min
    ? `from ${area.min.x}, ${area.min.y}, ${area.min.z} to ${area.max.x}, ${area.max.y}, ${area.max.z}`
    : `, ${area.radius} blocks round ${area.x}, ${area.z}`);

/**
 * Listens for the area words in the chat (player_words.js), for as long as the module is on: a player's own
 * message that is one is taken here and answered, and never reaches the model.
 * @param {object} ctx - the module's context
 * @param {object} options
 * @param {() => object} options.book - the area book of the world and dimension the bot is in, from loadAreaBook
 * @param {object[]} [options.fixed] - the areas from the settings, from compileArea: listed, never changed here
 * @param {() => ({x: number, z: number}|null)} [options.standing] - where the bot stands
 * @param {(source: string) => string} [options.origin] - who a message is from (turn/origin.js)
 * @param {(text: string) => void} [options.say] - how the bot answers
 */
export function areaListener(ctx, { book, fixed = [], standing = () => null, origin, say = text => ctx.agent.openChat?.(text) }) {
    const fixedNamed = name => fixed.find(area => same(area.name, name)) ?? null;
    const reply = (source, asked, nameless) => {
        if (asked.error) return asked.error;
        const areas = book();
        if (asked.list) {
            const all = [...fixed.map(area => `"${area.name}" (from my settings)`), ...areas.list().map(area => `"${area.name}" (${area.by ?? 'a player'})`)];
            return all.length ? `Protected areas: ${all.join(', ')}.` : 'No protected areas here. Mark one with !protectArea <name> <radius>, standing in the middle of it.';
        }
        // An area is its marker's to change, so one is marked and taken away under a name.
        if (nameless) return `Only who marked an area can change it, and ${WHO_ARE_YOU}`;
        const name = asked.remove ?? asked.add.name;
        const inSettings = fixedNamed(name);
        if (inSettings) return `"${inSettings.name}" is set in my settings, so it can't be changed from the chat.`;
        const before = areas.named(name);
        if (before?.by && before.by !== source) return `"${before.name}" was marked by ${before.by}: only ${before.by} can change it.`;
        if (asked.remove) {
            if (!before) return `I know no protected area called "${name}". !protectedAreas lists them.`;
            areas.remove(name);
            areas.save();
            return `Okay, ${source}: "${before.name}" is no longer protected.`;
        }
        let area = asked.add, here = '';
        if (area.here) {
            const feet = standing();
            if (!feet) return 'I can\'t tell where I stand right now: give the middle too, as !protectArea <name> <x> <z> <radius>.';
            area = { name: area.name, x: Math.floor(feet.x), z: Math.floor(feet.z), radius: area.radius };
            here = ' (where I stand)';
        }
        const added = areas.add(area, { by: source });
        if (added.error) return added.error;
        areas.save();
        return `Okay, ${source}: "${area.name}" is protected${area.min ? ' ' : ''}${whereText(area)}${here}. I break nothing there, and walk round it when the way round is short.`
            + (added.replaced ? ' That takes the place of the area of that name from before.' : '');
    };
    listenToPlayers(ctx, { origin, take(source, message, { nameless }) {
        const asked = parseAreaWord(message);
        if (!asked) return false;
        say(reply(source, asked, nameless));
        return true;
    } });
}

/**
 * Turns the areas on for a module: the ones from the settings and the ones players mark, read as they are now
 * by whoever asks, with players' words listened for and routes priced, for as long as the module is on.
 * @param {object} ctx - the module's context
 * @param {object} options
 * @param {object[]} options.fixed - the areas from the settings, from compileArea
 * @param {string} options.baseDir - the folder the marked areas are kept under
 * @param {() => string} options.scope - the world and dimension the bot is in now
 * @param {(source: string) => string} [options.origin] - who a message is from (turn/origin.js)
 * @returns {{all: () => object[]}} `all` is every area that holds where the bot is now
 */
export function installAreas(ctx, { fixed, baseDir, scope, origin }) {
    const { bot } = ctx;
    // The book of the world and dimension the bot is in; another is opened when it goes through a portal. Which
    // one is asked for on every step of a route search, so it is told apart by what a scope is made from.
    let book = null, bookOf = null, all = fixed, allOf = null;
    const bookNow = () => {
        const made = `${bot.game?.dimension}|${bot.worldIdentity}`;
        if (book && made === bookOf) return book;
        const now = scope();
        if (book?.scope !== now) book = loadAreaBook(baseDir, { scope: now });
        bookOf = made;
        return book;
    };
    const allNow = () => {
        const marked = bookNow().compiled();
        if (marked !== allOf) { allOf = marked; all = marked.length ? [...fixed, ...marked] : fixed; }
        return all;
    };
    areaListener(ctx, { book: bookNow, fixed, origin, standing: () => bot.entity?.position ?? null });
    addPlaceCosts(ctx, areaPrices(allNow, () => bot.game?.dimension ?? 'overworld'));
    return { all: allNow };
}
