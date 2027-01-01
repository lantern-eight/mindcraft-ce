// SPDX-License-Identifier: CC0-1.0
// What the model can ask of world memory, and how the answers read.
//
// The model never sees the store itself. It asks short questions and gets short answers, so the prompt
// stays small however much the bot remembers:
//   !recall(what)     a block name, a kind of thing ("chest", "door"), an item ("iron": what is in the
//                     chests it opened), an animal, a crop, a place name, "village", "cave", or "changes"
//   !places           the places it knows, near and far, and what is at each
//   !namePlace(name)  names the place it is standing in
//   !rememberToldPlace(name, where)   a place a player told it of, kept apart until seen (told.js)
//   !goToPlace(name)  walks to a place, told or seen (registered as an action when memory is set up)
// What it noticed along the way is told in passing as well, once (news.js).
//
// Everything here is text built from the store. Nothing reads the live world.
import { byKind, whereFrom } from '../library/where.js';
import { ago } from '../library/how_long.js';
import { mobAsked, woolCounts } from '../library/sheep.js';
import { javaName } from '../edition/java_names.js';
import { isCrop, isHerdAnimal, kindOf } from './kinds.js';
import { confirm, parseWhere, seenSpot } from './told.js';
import { loadPlaces } from './places.js';
import { scopeDir } from '../scope/files.js';
import { topographyList } from '../commands/topography.js';
import { terrainUnavailableMessage } from '../topography/service.js';
import settings from '../settings.js';
import { storeOf } from './handle.js';
import { placeCalled } from './home.js';
import { blockLeads, cropLeads, holderLeads, mobLeads } from './leads.js';
import { isVillage } from './villages.js';
import { ask } from '../framework/index.js';
import { CHEST_OWNERS, FIELD_OWNERS } from './points.js';
import { askerOf } from '../turn/asker.js';

export { ago };

// Words the model might use for a kind of thing, beyond exact block names.
const KIND_WORDS = { container: 'container', containers: 'container', storage: 'container', chests: 'container',
    workstation: 'workstation', workstations: 'workstation', door: 'passage', doors: 'passage', gate: 'passage',
    bed: 'bed', beds: 'bed', sign: 'sign', signs: 'sign', portal: 'portal', portals: 'portal',
    ore: 'ore', ores: 'ore', spawner: 'spawner', spawners: 'spawner' };

/** How long the walk is along the trail, when the trail joins here to there. Empty when it doesn't. */
function walkText(memory, here, target) {
    const start = memory.trail.nearest(here, { maxDistance: 8, levelWeight: 2 });
    const end = target.from ?? memory.trail.nearest(target, { maxDistance: 8, levelWeight: 2 })?.id;
    if (!start || end == null) return '';
    const route = memory.trail.route(start.id, end);
    return route ? `, about ${Math.max(1, Math.round(route.seconds))} seconds on foot by a way you know` : '';
}

/** "chest 4, furnace 2, red_bed 1", the most first: all of it, or the first `most` kinds and how many more there are. */
function contentsOf(items, most = Infinity) {
    const kinds = Object.entries(items).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, n]) => `${name} ${n}`);
    return kinds.slice(0, most).join(', ') + (kinds.length > most ? ` and ${kinds.length - most} other kinds` : '');
}

/** What a place holds, as `contentsOf` says it, from the things remembered inside its box. */
function placeContents(memory, place, most) {
    const counts = {};
    for (const thing of memory.things.within(place.min, place.max)) {
        if (thing.kind !== 'ore') counts[thing.name] = (counts[thing.name] ?? 0) + 1;
    }
    return contentsOf(counts, most);
}

/** "300, ?, -120": a told spot as it was said, with an unknown height as "?". */
const toldAt = spot => `${Math.floor(spot.x)}, ${spot.y === null ? '?' : Math.floor(spot.y)}, ${Math.floor(spot.z)}`;
const teller = place => (place.told?.by ? `told by ${place.told.by}` : 'told');

function placeLine(memory, here, place, t = Date.now(), most = Infinity) {
    if (place.kind === 'told') {
        // Only what was said, and that it hasn't been seen: nothing here may pass for something seen.
        return `- "${place.name}" (${teller(place)} ${ago(t - place.told.at)}, not seen yet) at ${toldAt(place.spot)}: ${whereFrom(here, place.spot)}`;
    }
    const label = place.name ? `"${place.name}"${place.told ? ` (${teller(place)}, since seen)` : ''}` : isVillage(memory, place) ? 'a village' : 'an unnamed site';
    const contents = placeContents(memory, place, most);
    const centre = { x: (place.min.x + place.max.x) / 2, y: (place.min.y + place.max.y) / 2, z: (place.min.z + place.max.z) / 2 };
    const where = place.distance !== undefined && place.distance <= 4 ? 'you are here' : whereFrom(here, place.spot ?? centre);
    const spot = place.spot ?? { x: Math.round(centre.x), y: place.min.y, z: Math.round(centre.z) };
    return `- ${label} near ${Math.floor(spot.x)}, ${Math.floor(spot.y)}, ${Math.floor(spot.z)}: ${contents || 'nothing remembered there'} (${where})`;
}

const listed = names => (Array.isArray(names) ? names : [names]);
/** The middle of a block, which a distance to it is measured to. */
const middleOf = ({ x, y, z }) => ({ x: x + 0.5, y: y + 0.5, z: z + 0.5 });

/** The colors of a flock, in brackets and with a space before them, where the bot made them out. */
const colorsOf = ({ wool }) => (wool ? ` (${woolCounts(wool)})` : '');

/**
 * What is at a place the bot remembers, for the question `what`: a count alone, unless the question leaves the name or the
 * color open.
 */
function whatIsAt(lead, what) {
    if (what.mob) return `${lead.count === 1 ? 'one' : lead.count}${mobAsked(what.mob).wool ? '' : colorsOf(lead)}`;
    if (what.item) return `${listed(what.item).filter(item => lead.items[item]).map(item => `${lead.items[item]} ${item}`).join(', ')} in the ${lead.name}`;
    if (what.crop) return `${lead.count} ripe ${lead.name}`;
    const asked = listed(what.block ?? []);
    if (asked.length === 1 && javaName(asked[0]) === javaName(lead.name)) return lead.count === 1 ? 'one' : lead.count;
    return lead.count === 1 ? lead.name : `${lead.count} ${lead.name}`;
}

const KINDS_TOLD = 6; // of what is at a place, where several are told in one sentence

/**
 * The nearest places the bot knows, named or not, and what is at each, as a sentence for a name it doesn't know; or null.
 * A site with no name and nothing left at it is no place to go to.
 */
function nearestPlaces(memory, here, { limit = 3, now = Date.now } = {}) {
    const known = memory.places.near(here, { limit: Infinity }).filter(place => place.name || placeContents(memory, place));
    if (!known.length) return null;
    const lines = known.slice(0, limit).map(place => placeLine(memory, here, place, now(), KINDS_TOLD).slice('- '.length));
    return `The nearest places you know: ${lines.join('; ')}.${known.length > limit ? ' !places lists more.' : ''}`;
}

/** The leads (leads.js) a question is answered with, for `lastSeenText`. */
function leadsFor(memory, here, what, { range, limit, first, mayTake, mayPick, t }) {
    if (what.mob) return mobLeads(memory, here, what.mob, t);
    if (what.item) return holderLeads(memory, here, listed(what.item)).filter(({ name, ...position }) => mayTake({ name, position }));
    if (what.crop) return cropLeads(memory, here, listed(what.crop), { ripe: true, beyond: range, mayPick });
    if (what.thing === 'field') return cropLeads(memory, here, null, { beyond: range });
    return blockLeads(memory, here, what.thing ? { kind: what.thing } : { names: listed(what.block) }, { beyond: range, enough: first ? Infinity : limit }).leads;
}

/**
 * Where the bot remembers what a search came up without, as a sentence (the LAST_SEEN slot, library/points.js). What can be
 * asked, and how, is said at `youRemember` (library/search_look.js).
 * @param {object} memory - from openMemory
 * @param {{x:number,y:number,z:number}} here - where the bot is
 * @param {{mob?: string, block?: string|string[], thing?: string, item?: string|string[], crop?: string|string[], place?: string}} what
 * @param {object} [options] - `range`, `limit`, `first` and `note`, as `youRemember` takes them
 * @param {(chest: {name, position}) => boolean} [options.mayTake] - whether the bot may take things out of a container
 * @param {(plant: {x, y, z, name}) => boolean} [options.mayPick] - whether the bot may pick a crop
 * @param {(chest: {x, y, z, name}) => string|null} [options.chestOwnerOf] - whose a chest is, in a word or two
 * @param {(field: {min, max}) => string|null} [options.fieldOwnerOf] - and whose a field is
 * @returns {string|null} null when it remembers none
 */
export function lastSeenText(memory, here, what, { range = -1, limit = 3, first = null, note = null, mayTake = () => true, mayPick = () => true, chestOwnerOf = () => null, fieldOwnerOf = () => null, now = Date.now } = {}) {
    if (what.place) return nearestPlaces(memory, here, { limit, now });
    const t = now();
    const leads = leadsFor(memory, here, what, { range, limit, first, mayTake, mayPick, t });
    const ownerOf = what.thing === 'field' ? fieldOwnerOf : what.block || what.thing ? chestOwnerOf : () => null;
    if (!leads.length) return null;
    if (first) leads.sort((a, b) => Boolean(first(b)) - Boolean(first(a)));
    const spots = leads.slice(0, limit).map(lead => {
        const when = lead.lastSeen ? `${what.item ? 'looked into' : 'seen'} ${ago(t - lead.lastSeen)}` : null;
        return `${whatIsAt(lead, what)} at ${lead.x}, ${lead.y}, ${lead.z}: ${[whereFrom(here, what.mob ? lead : middleOf(lead)), when, ownerOf(lead), note?.(lead)].filter(Boolean).join(', ')}`;
    });
    return `You remember ${spots.join('; ')}.`;
}

const LANDMARKS = ['container', 'workstation', 'bed', 'portal', 'spawner'];
const LANDMARK_KINDS = 5; // the most told of, the nearest first

/**
 * What stands about that the bot has seen since a look round began (LOOK_ROUND, perception/points.js): chests, workplaces,
 * beds, portals. Ores and doors are left out, which there can be a great many of.
 * @returns {string|null}
 */
export function landmarksText(memory, here, since) {
    const seen = memory.things.list({ kinds: LANDMARKS }).filter(thing => thing.lastSeen >= since);
    return seen.length ? `Standing there: ${byKind(seen.map(thing => ({ name: thing.name, position: middleOf(thing) })), here, LANDMARK_KINDS)}.` : null;
}

/**
 * Text for !recall.
 * @param {object} memory - from openMemory
 * @param {{x:number,y:number,z:number}} here - where the bot is
 * @param {string} what - what the model asked about
 */
export function recallText(memory, here, what, { limit = 5, now = Date.now, ownerOf = () => null, chestOwnerOf = () => null } = {}) {
    const query = String(what ?? '').trim();
    const key = query.toLowerCase().replace(/\s+/g, '_');
    const t = now();
    const sections = [];
    const hitLine = (hit, first, label = '') => `- ${label}at ${hit.x}, ${hit.y}, ${hit.z}: ${whereFrom(here, middleOf(hit))}`
        + `${hit.lastSeen ? `, seen ${ago(t - hit.lastSeen)}` : ''}${first ? walkText(memory, here, hit) : ''}`;

    if (key === 'changes') {
        const notes = memory.changes.recent(limit);
        return notes.length ? `CHANGES YOU NOTICED (newest first)\n${notes.map(note => `- ${ago(t - note.at)}: ${note.text}`).join('\n')}`
            : 'You have not noticed any place changing.';
    }

    const place = placeCalled(memory, query);
    if (place) {
        const walk = place.kind === 'told' ? '' : walkText(memory, here, { ...(place.spot ?? place.min), from: place.crumb });
        sections.push(`PLACE\n${placeLine(memory, here, place, t)}${walk}`);
    }

    if (/^villages?$/.test(key)) {
        const villages = memory.places.near(here, { limit: Infinity }).filter(one => one.kind !== 'told' && one.id !== place?.id && isVillage(memory, one));
        if (villages.length) sections.push(`VILLAGES YOU HAVE SEEN (nearest first)\n${villages.slice(0, limit).map(village => placeLine(memory, here, village, t, KINDS_TOLD)).join('\n')}`);
    }

    if (/^caves?(_openings?)?$/.test(key)) {
        const openings = memory.places.openingsNear(here, { limit });
        if (openings.length) sections.push(`CAVE OPENINGS YOU HAVE SEEN (nearest first)\n${openings.map((opening, i) => hitLine(opening, i === 0) + (opening.down ? ', going down' : '')).join('\n')}`);
    }

    const { kind: animal, wool } = mobAsked(key);
    if (isHerdAnimal(animal) || key === 'animals') {
        const herds = memory.things.herdsNear(here, { kind: key === 'animals' ? null : animal, wool, limit });
        if (herds.length) sections.push(`ANIMALS YOU REMEMBER\n${herds.map((herd, i) => `- ${herd.kind} x${herd.count}${colorsOf(herd)} near ${herd.x}, ${herd.y}, ${herd.z}: `
            + `${whereFrom(here, herd)}, seen ${ago(t - herd.lastSeen)}${i === 0 ? walkText(memory, here, herd) : ''}`).join('\n')}`);
    }

    if (isCrop(key) || key === 'crops' || key === 'fields') {
        const fields = memory.things.fieldsNear(here, { crop: isCrop(key) ? key : null, limit });
        // Whose each field is comes from whatever keeps that (farming's field book), when it is on.
        const whose = field => { try { return field.min && field.max ? ownerOf(field) : null; } catch { return null; } };
        if (fields.length) sections.push(`FIELDS YOU REMEMBER\n${fields.map((field, i) => `- ${field.crop} x${field.count} (${field.ripe} ripe when last seen${whose(field) ? `, ${whose(field)}` : ''}) near `
            + `${Math.round(field.x)}, ${Math.round(field.y)}, ${Math.round(field.z)}: ${whereFrom(here, field)}, seen ${ago(t - field.lastSeen)}${i === 0 ? walkText(memory, here, field) : ''}`).join('\n')}`);
    }

    // Blocks. Things come with when they were last seen and where the bot stood; plain blocks come from the cells.
    // Whose each chest is comes from whatever keeps that (chest sorting's chest book), when it is on.
    const whoseChest = thing => { try { return chestOwnerOf(thing) || null; } catch { return null; } };
    const kind = KIND_WORDS[key] ?? kindOf(key);
    if (kind && kind !== 'ore') {
        const hits = memory.things.nearest(kindOf(key) ? [key] : null, here, { kinds: [kind], limit });
        if (hits.length) {
            const lines = hits.map((hit, i) => hitLine(hit, i === 0, kindOf(key) ? '' : `${hit.name} `)
                + `${whoseChest(hit) ? `; ${whoseChest(hit)}` : ''}`
                + `${hit.contents ? `; inside ${ago(t - hit.contents.at)}: ${contentsOf(hit.contents.items) || 'nothing'}` : ''}${hit.text ? `; it says "${hit.text}"` : ''}`);
            const more = kindOf(key) ? memory.things.count(key) - hits.length : 0;
            sections.push(`REMEMBERED ${key} (nearest first)\n${lines.join('\n')}${more > 0 ? `\n- and ${more} more farther away` : ''}`);
        }
    } else if (key) {
        // Ore and plain blocks lie together, so each line is a vein, a wood, a stretch of sand.
        const { leads, whole } = blockLeads(memory, here, KIND_WORDS[key] ? { kind } : { names: [key] }, { enough: limit });
        if (leads.length) {
            const lines = leads.slice(0, limit).map((lead, i) => hitLine(lead, i === 0, `${lead.name} x${lead.count} `));
            const more = leads.slice(limit).reduce((n, lead) => n + lead.count, 0);
            sections.push(`REMEMBERED ${key} (nearest first)\n${lines.join('\n')}${!whole ? '\n- and more farther away' : more ? `\n- and ${more} more farther away` : ''}`);
        }
    }

    // Items: what was in the containers it opened, or on the shelves whose fronts it saw.
    const holders = memory.things.findItem(key, here, { limit });
    if (holders.length) {
        sections.push(`IN CONTAINERS YOU LOOKED INTO\n${holders.map((hit, i) => `- ${hit.name} at ${hit.x}, ${hit.y}, ${hit.z}${whoseChest(hit) ? ` (${whoseChest(hit)})` : ''}: ${contentsOf(hit.items)} `
            + `(looked ${ago(t - hit.lookedAt)}), ${whereFrom(here, middleOf(hit))}${i === 0 ? walkText(memory, here, hit) : ''}`).join('\n')}`);
    }

    if (sections.length) return sections.join('\n');
    return `You don't remember any "${query}". You remember every block you have seen, things like chests and doors, what was in `
        + 'the containers you looked into, places, villages, caves, fields, animals, and "changes". Explore to see more.';
}

/** Text for !places. */
export function placesText(memory, here, { limit = 10, now = Date.now } = {}) {
    const places = memory.places.near(here, { limit });
    if (!places.length) return "You don't know of any places yet. A place is found when you see chests, workstations, beds or doors together. "
        + 'You can also name the spot you stand on with !rememberHere.';
    return `PLACES YOU KNOW (nearest first)\n${places.map(place => placeLine(memory, here, place, now())).join('\n')}`;
}

/**
 * Text for !rememberToldPlace: a player said where a place is. It is kept as told until the bot sees the
 * spot, and only a player can tell: the bot acting on its own idea gets a refusal, so the model can't
 * make up a place and call it told.
 * @param {object} memory - from openMemory
 * @param {{x,y,z}} here - where the bot is
 * @param {{asked?: boolean|null, by?: string|null}} [behind] - who is behind the request (turn/asker.js)
 */
export function tellPlace(memory, here, name, where, behind = {}) {
    const label = String(name ?? '').trim();
    if (!label) return 'Give the place a name.';
    if (behind.asked === false) return 'Only a player can tell you where a place is. Ask one, or go and look for it yourself.';
    const spot = parseWhere(where);
    if (!spot) return `Could not read "${where}" as a position. Give it as "x y z", or "x z" when the height wasn't said, e.g. "300 64 -120" or "300 -120".`;
    const by = behind.by ?? null;
    const { place, taken } = memory.places.tell(label, spot, { by });
    if (taken) {
        return `You already have a place called "${label}" that you have seen yourself, ${whereFrom(here, taken.spot ?? taken.min)}. `
            + `It was kept. The told spot ${toldAt(spot)} is ${whereFrom(here, spot)}; tell it again under another name to keep it too.`;
    }
    // The bot may have seen that spot already, before anyone told it what it is.
    const seen = seenSpot(memory.cells, place.spot);
    if (seen) return `${confirm(memory, place, seen).text} You had seen that spot already.`;
    return `Saved "${label}", ${by ? `as ${by} told you` : 'as you were told'}: ${toldAt(spot)}, ${whereFrom(here, spot)}. `
        + `You haven't seen it; it will count as seen once you have. !goToPlace("${label}") goes there.`;
}

const DIMENSION_LABELS = { overworld: 'the Overworld', the_nether: 'the Nether', the_end: 'the End' };

/**
 * A waypoint a player shared in chat (waypoints.js) becomes a told place, as if they had said where it is.
 * One in another dimension goes into that dimension's places, for when the bot is there.
 * @param {object} options
 * @param {object|null} options.memory - the open memory; null when world memory is off
 * @param {object} options.here - the bot's position
 * @param {string} options.scope - the open memory's scope, ending in its dimension (scope/scope.js `scopeOf`)
 * @param {string} options.baseDir - the folder holding every scope's memory
 * @param {string} options.player - who shared it
 * @param {{name: string, spot: object, dimension: string|null, format: string}} options.waypoint
 * @returns {string|null} the chat answer, or null to leave the message to the model
 */
export function tellWaypoint({ memory, here, scope, baseDir, player, waypoint }) {
    if (!memory || !scope) return null;
    const { name, spot, format } = waypoint;
    const current = scope.split('/').at(-1);
    const dimension = waypoint.dimension ?? current;
    if (dimension !== current) {
        // Another dimension's memory is shut while the bot is here: open its places, tell, and save.
        const other = scope.replace(/[^/]+$/, dimension);
        const dir = scopeDir(baseDir, other);
        const places = loadPlaces(dir, { scope: other });
        const { taken } = places.tell(name, spot, { by: player });
        const label = DIMENSION_LABELS[dimension] ?? dimension;
        if (taken) return `I already have a place called "${name}" in ${label}. Share it under another name to keep it too.`;
        places.save(dir);
        memory.changes.note(`${player} shared a ${format} waypoint: "${name}" at ${toldAt(spot)} in ${label}. It is saved with `
            + `that dimension's places, as told, for when you are there.`);
        return `Got it, ${player}: "${name}" at ${toldAt(spot)} in ${label}.`;
    }
    const text = tellPlace(memory, here, name, `${spot.x} ${spot.y ?? ''} ${spot.z}`, { asked: true, by: player });
    const place = memory.places.byName(name);
    memory.changes.note(`${player} shared a ${format} waypoint. ${text}`);
    if (place?.kind === 'told') return `Got it, ${player}: "${name}" at ${toldAt(spot)}. I haven't seen it yet.`;
    if (place?.told?.by === player) return `Got it, ${player}: "${name}" at ${toldAt(spot)}. I've seen that spot already.`;
    return `I already have a place called "${name}". Share it under another name to keep it too.`;
}

/**
 * !forgetPlace: takes back a place the bot was told of and hasn't seen. A place it saw is kept: a name can be
 * given to it again with !namePlace, but what it saw stays in memory.
 */
export function forgetPlace(memory, here, name) {
    const place = memory.places.byName(name);
    const label = String(name ?? '').trim();
    if (!place) return `You don't know a place called "${label}". ${nearestPlaces(memory, here) ?? 'You know of no place yet.'}`;
    if (place.kind !== 'told') return `"${place.name}" is a place you have seen yourself, so it stays. Only a told place you haven't seen yet can be forgotten.`;
    memory.places.untell(place.id);
    return `Forgot "${place.name}"${place.told?.by ? `, which ${place.told.by} told you of` : ''}.`;
}

/**
 * !goToPlace: walks to a place by name, whether the bot saw it or was told of it.
 * @param {object} agent
 * @param {string} name
 * @param {object} deps
 * @param {(bot, spot: {x,y,z}) => Promise<boolean>} deps.goTo - walks there; a spot's y may be null (a told
 *   place with no height), which means "anywhere at that x and z"
 * @param {() => Promise<void>} [deps.settle] - waits for the look-around the arrival started, so a told
 *   spot the bot has just come to is checked against what it saw
 * @returns {Promise<{arrived: boolean, text: string}>} what happened
 */
export async function goToPlace(agent, name, { goTo, settle = async () => {} }) {
    const memory = memoryOf(agent);
    const ended = (arrived, text) => ({ arrived, text });
    if (!memory) return ended(false, OFF);
    const place = placeCalled(memory, name);
    if (!place) return ended(false, `You don't know a place called "${String(name).trim()}". ${nearestPlaces(memory, agent.bot.entity.position) ?? 'You know of no place yet.'}`);
    const centre = { x: Math.floor((place.min.x + place.max.x) / 2) + 0.5, y: place.min.y, z: Math.floor((place.min.z + place.max.z) / 2) + 0.5 };
    const spot = place.spot ?? centre;
    const reached = await goTo(agent.bot, spot);
    if (!reached) return ended(false, `Could not reach "${place.name}".`);
    if (place.kind !== 'told') return ended(true, `You are at "${place.name}".`);
    await settle();
    // Seen on the way in, the place now says so, and its note follows this answer.
    if (memory.places.byName(name)?.kind !== 'told') return ended(true, `You are at "${place.name}".`);
    return ended(true, `You are where you were told "${place.name}" is, but you haven't seen the spot itself yet. Look around, or ask whoever told you.`);
}

/**
 * Names the place the bot is standing in when it has no name yet, or else the bare spot. A place that already has
 * a name keeps it (places.remember), so naming a spot beside "home" never renames home.
 */
export function namePlace(memory, here, name) {
    const label = String(name).trim();
    const site = memory.places.at(here);
    const place = memory.places.remember(label, here, { crumb: memory.trail.current });
    if (site && place.id === site.id) return `This place is now called "${label}".`;
    if (site?.name && site.name.toLowerCase() !== label.toLowerCase()) return `Saved this spot as "${label}". "${site.name}" nearby keeps its name.`;
    return `There is no known site here, so this spot is saved as "${label}".`;
}

const memoryOf = storeOf;
// Whose a remembered field is, as whoever keeps a field book says (points.js).
const fieldOwnerOf = (agent, field) => ask(agent, FIELD_OWNERS)(field) ?? null;
// Whose a remembered chest is, as whoever keeps a chest book says (points.js).
const chestOwnerOf = (agent, thing) => ask(agent, CHEST_OWNERS)(thing) ?? null;
const OFF = 'World memory is off (set world_memory to true in settings.js).';
const NOT_IN_WORLD = 'You are not in the world right now.';

// Asks memory something from where the bot stands. Before it spawns, or while it respawns, it stands nowhere.
function fromHere(agent, ask) {
    const memory = memoryOf(agent);
    if (!memory) return OFF;
    const here = agent.bot?.entity?.position;
    return here ? ask(memory, here) : NOT_IN_WORLD;
}

// The map's !mapRecall (Cartography) tells what the ground was like at a spot given by x and z. A question put
// to this command as a spot goes on to the map whenever the map is on, with the checks !mapRecall itself gets: a
// !mapRecall blocked for this agent is not reached this way, and outside the overworld the map has no ground to tell.
const mapRecall = topographyList.find(command => command.name === '!mapRecall');
const mapOn = agent => (agent.prompter?.profile?.cartography_enabled ?? settings.cartography_enabled ?? false) !== false;
const mapBlocked = agent => (agent.blocked_actions ?? settings.blocked_actions ?? []).includes('!mapRecall');
const SPOT = /^\s*(-?\d+)\s*[\s,]\s*(-?\d+)\s*$/;

export const recallCommand = {
    name: '!recall',
    description: 'Ask what you remember, however far away: a block type ("sand", "iron_ore"), a kind of thing ("chest", "door", "bed"), '
        + 'an item to find in the containers you looked into ("iron"), an animal, a crop, a place name, "village", "cave", or "changes" for what you noticed had changed. '
        + 'With the map on, a spot as "x z" tells what the ground there was like.',
    params: { 'what': { type: 'string', description: 'What to recall.' } },
    perform: (agent, what) => {
        const spot = mapRecall && mapOn(agent) && !mapBlocked(agent) ? String(what ?? '').match(SPOT) : null;
        if (spot) return terrainUnavailableMessage(agent) ?? mapRecall.perform(agent, Number(spot[1]), Number(spot[2]));
        return fromHere(agent, (memory, here) => recallText(memory, here, what,
            { ownerOf: field => fieldOwnerOf(agent, field), chestOwnerOf: thing => chestOwnerOf(agent, thing) }));
    },
};

export const placesCommand = {
    name: '!places',
    description: 'List the places you know of, nearest first, with what you remember at each.',
    perform: agent => fromHere(agent, placesText),
};

export const rememberToldPlaceCommand = {
    name: '!rememberToldPlace',
    description: 'Remember a place a player told you about: a name, and where they said it is, as "x y z", or "x z" when they gave no height. '
        + 'Only for what a player said. It stays unconfirmed until you see it yourself.',
    params: {
        'name': { type: 'string', description: 'What to call the place.' },
        'where': { type: 'string', description: 'The position the player gave, e.g. "300 64 -120" or "300 -120".' },
    },
    perform: (agent, name, where) => fromHere(agent,
        (memory, here) => tellPlace(memory, here, name, where, askerOf(agent).behind())),
};

export const forgetPlaceCommand = {
    name: '!forgetPlace',
    description: 'Forget a place you were told of and haven\'t seen, when a player takes it back or it was a mistake.',
    params: { 'name': { type: 'string', description: 'The name of the told place.' } },
    perform: (agent, name) => fromHere(agent, (memory, here) => forgetPlace(memory, here, name)),
};

export const namePlaceCommand = {
    name: '!namePlace',
    description: 'Give a name to the place you are standing in (a site you found, or just this spot). A place that already has a name keeps it.',
    params: { 'name': { type: 'string', description: 'The name for this place.' } },
    perform: (agent, name) => fromHere(agent, (memory, here) => namePlace(memory, here, name)),
};

/** The commands the module adds, in the order the model is told of them. `!goToPlace`, an action, is added beside them (install.js). */
export const memoryList = [recallCommand, placesCommand, namePlaceCommand, rememberToldPlaceCommand, forgetPlaceCommand];
