// SPDX-License-Identifier: CC0-1.0
// What the model can do with building plans, and how the answers read.
//
//   !planBuilding(name, x, y, z, parts)   writes a building down, and says what it takes
//   !buildPlan(name)                      builds on, a stretch at a time, from what stands there
//   !buildPlans()                         the plans here, and how far each is
//   !schematics()                         the saved buildings there are to build from
//   !planSchematic(name, schematic, ...)  writes a plan of one of those
//   !saveBuilding(name, x, y, z, ...)     looks over a building that stands there, and saves it as one more of those
import * as mc from '../../utils/mcdata.js';
import { asAction } from '../action/as_action.js';
import { stuckHolder } from '../action/stuck_hold.js';
import { assertActionOwner } from '../action_context.js';
import { editionOf } from '../edition/index.js';
import { youRemember } from '../library/search_look.js';
import { canTurn, placedStates, unsettable } from '../library/turned_blocks.js';
import { toolResult } from '../tool_result.js';
import { askerOf } from '../turn/asker.js';
import { MAX_CELLS, MAX_SIDE, backwards, cellsOf, floating, insideOf, readParts, shutDoors, unhung } from './plan.js';
import { planName } from './plan_book.js';
import { asParts, frontOf, quartersTo, readSwaps, sizeOf, tidy, turned } from './schematic.js';
import { MOST_AT_ONCE, buildStretch, holdsAnother, isBody, isShutIn, needs, needsClimbing, openUnder, seenAt, standing } from './build.js';
import { sidesOf } from './extent.js';
import { lookOver } from './look_over.js';
import { survey } from './survey.js';

const NAMED_AT_MOST = 5;
const listed = items => Object.entries(items).sort(([, a], [, b]) => b - a).map(([item, count]) => `${count} ${item}`).join(', ');
const spot = ({ x, y, z }) => `(${x}, ${y}, ${z})`;
const some = (cells, words = spot) => cells.slice(0, NAMED_AT_MOST).map(words).join(', ') + (cells.length > NAMED_AT_MOST ? ` and ${cells.length - NAMED_AT_MOST} more` : '');

/** What is wrong with a part's block in this game, or null. */
function wrongBlock(bot, { name, states }) {
    if (name === 'air') return Object.keys(states).length ? 'air has no states' : null;
    const block = mc.blockToPlace(bot.registry, name)?.block;
    if (!block) return `${name} is not a block type.${mc.matchingNameHint(name, 'blocks')}`;
    for (const [key, value] of Object.entries(states)) {
        const values = editionOf(bot.registry).builderValues(bot.registry, block, key);
        if (!values?.includes(value)) return `${name} has no state ${key}=${value}${values?.length ? `; its ${key} is one of ${values.join(', ')}` : ''}.`;
    }
    const never = bot.modes?.isOn?.('cheat') ? [] : unsettable(mc.javaNameOf(block), states);
    return never.length ? `Placing ${name} by hand can't give ${never.join(', ')}. Leave that out.` : null;
}

/**
 * Reads a plan into its blocks: `{ cells }`, or `{ error }`. What is open under its lowest layer is filled when the plan
 * has a foundation, and the room inside is kept free of land; both go by the ground as the bot has seen it by now.
 */
function readPlan(bot, text, corner) {
    const { parts, foundation, error } = readParts(text);
    if (error) return { error };
    for (const part of [...parts, ...(foundation ? [{ name: foundation, states: {} }] : [])]) {
        const wrong = wrongBlock(bot, part);
        if (wrong) return { error: wrong };
    }
    const { cells, error: tooLarge } = cellsOf(parts, corner);
    if (tooLarge) return { error: tooLarge };
    const under = foundation && foundation !== 'air' ? openUnder(bot, cells, foundation) : [];
    return { cells: [...under.map(spot => ({ ...spot, name: foundation, states: {}, under: true })), ...cells, ...insideOf(cells).map(spot => ({ ...spot, name: 'air', states: {}, inside: true }))], own: cells, foundation };
}

/** What a plan still takes, in a sentence or two. */
function shortOf(bot, toPlace) {
    const { missing } = needs(bot, toPlace);
    return Object.keys(missing).length ? ` You are short of ${listed(missing)}.` : '';
}
/** Which chests hold some of it, of those the bot may take from. */
const heldElsewhere = (bot, toPlace) => youRemember(bot, { item: Object.keys(needs(bot, toPlace).missing) });

const wetNote = wet => (wet ? ` ${wet} of the spots that are to be open hold water or lava, which can't be dug out: they stay as they are.` : '');
const hiddenNote = hidden => (hidden ? ` ${hidden} of the spots that are to be open are out of sight, so what is there isn't known.` : '');
/** How a building's lowest layer lies on the ground there. */
function groundNote(bot, cells) {
    const open = openUnder(bot, cells), under = new Set(open.map(({ x, z }) => `${x},${z}`)).size;
    return under ? ` The ground falls away under it: ${under} of the blocks of its lowest layer hang over open air. Add the part "cobblestone foundation" to fill that down to the ground (about ${open.length} blocks), or move the plan.` : '';
}
/** Whether a block fills its spot, so that nobody gets through. Stairs and slabs may lead up to a door. */
const fills = bot => ({ name }) => name !== 'air' && !/_(stairs|slab|carpet|door|trapdoor)$/.test(name) && bot.registry.blocksByName[mc.blockToPlace(bot.registry, name)?.block]?.boundingBox === 'block';
/** The doors of a plan that lead nowhere. */
function doorNote(bot, cells) {
    const [shut] = shutDoors(cells, fills(bot));
    return shut ? ` Nobody can walk through the door at ${spot(shut.door)}: the plan has ${shut.by.name} right next to it, at ${spot(shut.by)}. The floor goes one layer below the door, and a room is two blocks high or more. Write the plan anew to change that.` : '';
}
const OPPOSITE = { north: 'south', south: 'north', east: 'west', west: 'east' };
/** The stairs of a plan that are turned the wrong way. */
function stairsNote(cells) {
    const wrong = backwards(cells), facing = wrong[0]?.states.facing;
    return wrong.length ? ` ${wrong.length} of its stairs face away from the next step up, like those at ${spot(wrong[0])}: they are facing=${facing} and should be facing=${OPPOSITE[facing]}. Write the plan anew to change that.` : '';
}
/** The ladders and wall torches of a plan that would fall off. */
function hangNote(bot, cells) {
    const loose = unhung(cells, spot => { const block = seenAt(bot, spot); return block && mc.javaNameOf(block.name); }), [first] = loose;
    if (!first) return '';
    const { cell, behind } = first, side = OPPOSITE[cell.states.facing];
    return ` ${loose.length} of its blocks would have nothing to hang on: the ${cell.name} at ${spot(cell)} is facing=${cell.states.facing}, so it hangs on the block to its ${side}, and ${behind.endsWith('air') ? 'nothing is' : `${behind} is`} there. It takes a whole block. Write the plan anew to change that.`;
}
const CLIMB = ' It is higher than you reach from the ground: bring a stack of dirt or cobblestone to climb on. You take it down again after.';

/** The name a new plan gets: its own, unless the plan that mends a saved building has that one. */
const nameFor = (book, name) => (book.find(name)?.saved ? `${planName(name).slice(0, 30)} copy` : name);

/** `!planBuilding`. `by`: the player who asked for it, or null when nobody plainly did. */
export function planBuilding(bot, book, name, x, y, z, text, by = null) {
    if (!planName(name)) return toolResult('failed', 'Give the plan a name.', 'bad_args');
    const corner = { x, y, z };
    const { cells, own, foundation, error } = readPlan(bot, text, corner);
    if (error) return toolResult('failed', `Nothing written down. ${error}`, 'bad_args');
    const blocks = cells.filter(cell => cell.name !== 'air');
    if (!blocks.length) return toolResult('failed', 'Nothing written down: the plan has no blocks, only air. To clear a box, use !fillBlocks with "air".', 'bad_args');
    const plan = book.keep({ name: nameFor(book, name), corner, parts: String(text), by });
    const now = standing(bot, cells), { total } = needs(bot, now.toPlace), short = shortOf(bot, now.toPlace);
    const built = own.filter(cell => cell.name !== 'air'); // the spot kept open before a door is no part of its size
    const ends = axis => [Math.min(...built.map(cell => cell[axis])), Math.max(...built.map(cell => cell[axis]))];
    const [[x1, x2], [y1, y2], [z1, z2]] = ['x', 'y', 'z'].map(ends);
    // A spot the bot hasn't seen may hold the plan up, so only what surely floats is told.
    const loose = floating(blocks, cell => { const block = seenAt(bot, cell); return !block || isBody(block); });
    return toolResult('ok', `The plan "${plan.name}" is written down: ${blocks.length} blocks, ${x2 - x1 + 1} x ${z2 - z1 + 1} and ${y2 - y1 + 1} high, from ${spot({ x: x1, y: y1, z: z1 })} to ${spot({ x: x2, y: y2, z: z2 })}.`
        + (now.placed ? ` ${now.placed} are in place.` : '')
        + (now.toPlace.length ? ` It takes ${listed(total)}.${short}${short && ' Get that first, or write the plan anew with less of it.'}${heldElsewhere(bot, now.toPlace)}` : '')
        + (now.toPlace.length && needsClimbing(bot, cells) ? CLIMB : '')
        + (now.inTheWay ? ` ${now.inTheWay} blocks stand in its way and will be dug out.` : '')
        + wetNote(now.wet)
        + (foundation ? '' : groundNote(bot, own))
        + doorNote(bot, own)
        + stairsNote(own)
        + hangNote(bot, own)
        + (loose.length ? ` Nothing would hold up ${loose.length} of its blocks: ${some(loose)}. Join them to the rest, or they can't be placed.` : '')
        + (plan.name === planName(name) ? '' : ` "${planName(name)}" is the plan of the building you saved, to mend it by, so this one has another name.`)
        + ` Build it with !buildPlan("${plan.name}").`);
}

/**
 * `!planSchematic`: writes a plan of a building somebody saved.
 * @param {object} shelf - from openShelf
 * @param {{door?: string, materials?: string, foundation?: string}} [how] - door: the side its front door is to be on
 */
export async function planSchematic(bot, book, shelf, name, schematic, x, y, z, { door = '', materials = '', foundation = '' } = {}, by = null) {
    const { blocks: saved, error, known } = await shelf.read(schematic);
    if (error) return toolResult('failed', `Nothing written down. ${error}${known?.length ? ` The schematics there are: ${known.join(', ')}.` : ''}`, 'bad_args');
    const swaps = readSwaps(materials);
    if (!swaps) return toolResult('failed', `Nothing written down. Can't read the materials "${materials}". Give what is to be used for what: "oak=spruce, cobblestone=stone_bricks".`, 'bad_args');
    const { blocks, leftOut } = tidy(saved, { has: hasBlock(bot), swaps });
    if (!blocks.length) return toolResult('failed', `Nothing written down. This game has none of the blocks in "${schematic}".`, 'bad_args');
    const front = frontOf(blocks), side = String(door ?? '').trim().toLowerCase();
    if (side && !(side in SIDES)) return toolResult('failed', `Nothing written down. "${door}" is no side. Give north, south, east or west.`, 'bad_args');
    const there = book.all().find(plan => plan.saved && plan.file && planName(plan.file) === planName(schematic) && plan.corner.x === x && plan.corner.y === y && plan.corner.z === z);
    if (there && !swaps.length && (!side || side === front)) return toolResult('ok', `Nothing to write down: that is where "${schematic}" stands, and its plan is "${there.name}". !buildPlan("${there.name}") puts back what is gone of it, and leaves everything else as it is.`);
    const now = side ? turned(blocks, quartersTo(front ?? 'south', side)) : blocks;
    const result = planBuilding(bot, book, name, x, y, z, [asParts(now), foundation && `${foundation} foundation`].filter(Boolean).join('; '), by);
    if (result.status !== 'ok') return result;
    const looks = front ? ` Its front door is on the ${side || front} side.` : '';
    return { ...result, text: `${result.text}${looks}${leftOutNote(leftOut)}` };
}
const SIDES = { north: true, east: true, south: true, west: true };
/** Whether the game has a block of this name, and an item that places it. */
const hasBlock = bot => name => { const placed = name && mc.blockToPlace(bot.registry, name); return Boolean(placed && bot.registry.itemsByName?.[placed.item]); };
const leftOutNote = leftOut => (Object.keys(leftOut).length ? ` Left out, since nobody can place it by hand here: ${listed(leftOut)}.` : '');

/** `!schematics` */
export async function schematics(bot, shelf) {
    const names = await shelf.names();
    if (!names.length) return `There are no schematics. A person can put saved buildings (.schem, .nbt, .litematic) in the folder "${shelf.folder}".`;
    const lines = await Promise.all(names.map(async name => {
        const { blocks: saved, error } = await shelf.read(name);
        if (error) return `- "${name}": can't be read. ${error}`;
        const { blocks, leftOut } = tidy(saved, { has: hasBlock(bot) }), size = sizeOf(blocks), front = frontOf(blocks);
        return `- "${name}": ${size.x} x ${size.z} and ${size.y} high, ${blocks.length} blocks${front ? `, its door to the ${front}` : ''}. It takes ${listed(needs(bot, blocks).total)}.${leftOutNote(leftOut)}`;
    }));
    return ['Schematics to build from, with !planSchematic:', ...lines].join('\n');
}

/** A block's states as Java has them. Of another edition's only those a click decides are sure to have Java's names. */
const javaStates = (bot, { name, states }) => (editionOf(bot.registry).name === 'java' ? states ?? {} : placedStates(name, Object.fromEntries(Object.entries(states ?? {}).filter(([key]) => JAVAS.has(key)))));
const JAVAS = new Set(['facing', 'half', 'type', 'axis', 'part', 'face', 'hanging']);

/**
 * `!saveBuilding`: looks a building over and saves it as a schematic, with a plan of it on the spot it stands on, to mend it by.
 * @param {{x: number, y: number, z: number}} from - a block of it, or a corner of the box it is in when `to` is given
 * @param {{to?: object|null, replace?: boolean}} [how] - to: the opposite corner. replace: whether to write over an earlier save
 */
export async function saveBuilding(bot, book, shelf, name, from, { to = null, replace = false } = {}, by = null) {
    const may = await shelf.mayKeep(name, { replace });
    if (may.error) return toolResult('failed', `Nothing saved. ${may.error}${may.taken ? ' Give another name, or say replace if the earlier save is no longer wanted.' : ''}`, may.taken ? 'name_taken' : 'bad_args');
    const box = to && { min: { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), z: Math.min(from.z, to.z) }, max: { x: Math.max(from.x, to.x), y: Math.max(from.y, to.y), z: Math.max(from.z, to.z) } };
    const size = ({ x, y, z }) => `${x} x ${z} and ${y} high`;
    const tooLarge = sides => toolResult('failed', `Nothing saved. It is ${sides}. At most ${MAX_SIDE} blocks each way and ${MAX_CELLS} blocks in all can be saved. Give two corners to save a part of it.`, 'too_large');
    if (box && Object.values(sidesOf(box)).some(side => side > MAX_SIDE)) return tooLarge(size(sidesOf(box)));
    const found = await survey(bot, { from, box, most: MAX_SIDE });
    assertActionOwner(bot);
    if (found.stopped) return toolResult('cancelled', 'Nothing saved: stopped on the way.', 'interrupted');
    if (found.noWay) return toolResult('failed', 'Nothing saved. You found no way round the building from where you stand, so you saw only one side of it. Walk up to it from another side, then save it again. Or give two opposite corners of it, to save what you can see from here.', 'no_path');
    if (found.none) return toolResult('failed', `Nothing saved. There is nothing that somebody built at ${spot(from)}, as far as you see. Give a block of its wall, or two corners.`, 'no_building');
    if (found.tooLarge) return tooLarge(`more than ${MAX_SIDE} blocks long, or goes on into something else that touches it`);
    if (found.blocks.length > MAX_CELLS) return tooLarge(`${found.blocks.length} blocks`);
    if (!found.blocks.length) return toolResult('failed', 'Nothing saved. There is no building between those corners, as far as you see.', 'no_building');

    const low = axis => found.blocks.reduce((least, block) => Math.min(least, block[axis]), Infinity), corner = { x: low('x'), y: low('y'), z: low('z') };
    const blocks = found.blocks.map(block => ({ x: block.x - corner.x, y: block.y - corner.y, z: block.z - corner.z, name: block.name, states: javaStates(bot, block) }));
    const { blocks: placeable, leftOut } = tidy(blocks, { has: hasBlock(bot) });
    if (!placeable.length) return toolResult('failed', 'Nothing saved. Nobody can place any of the blocks there by hand.', 'no_building');
    const { name: file } = await shelf.save(name, blocks, { replace, by: bot.username, dataVersion: bot.registry.version?.dataVersion });

    // The plan says what stands there now, so what is gone later can be put back. Land that is blown away from under it as well.
    const own = placeable.map(block => ({ ...block, x: block.x + corner.x, y: block.y + corner.y, z: block.z + corner.z }));
    const rests = !openUnder(bot, own).length, former = book.find(file);
    const plan = book.keep({ name: former && !former.saved ? `${file} as it stood` : file, corner, parts: [asParts(placeable), rests && 'dirt foundation'].filter(Boolean).join('; '), by, saved: true, file });
    const unturned = found.blocks.filter(block => !block.states && canTurn(block.name)).length, front = frontOf(placeable);
    const far = { x: corner.x + sizeOf(blocks).x - 1, y: corner.y + sizeOf(blocks).y - 1, z: corner.z + sizeOf(blocks).z - 1 };
    return toolResult('ok', `Saved as the schematic "${file}": ${size(sizeOf(blocks))}, ${blocks.length} blocks, from ${spot(corner)} to ${spot(far)}${front ? `, its front door to the ${front}` : ''}.`
        + (found.unknown.length ? ` ${found.unknown.length} spots in it are out of sight, like ${spot(found.unknown[0])}: what is there isn't in the file.` : '')
        + (found.guessed ? ` ${found.guessed} blocks nobody can see, as under a wall, are taken to be like those beside or over them.` : '')
        + (unturned ? ` Which way ${unturned} of its blocks are turned you didn't see.` : '')
        + leftOutNote(leftOut)
        + ' What is in chests and on signs, pictures and armor stands aren\'t saved.'
        + (to ? '' : ' If that is too much or too little, save it again with replace and two of its corners.')
        + ` Build it somewhere else with !planSchematic. To mend it here when something of it is gone: !buildPlan("${plan.name}").`);
}

/**
 * A plan's blocks for building. Of a building that was saved as it stood, only what is gone goes back in: whoever lives there may
 * have changed the rest, so a spot that holds another block now is left, and nothing is cleared. What nobody can see for the blocks
 * round it is there still.
 */
function readForBuilding(bot, plan) {
    const read = readPlan(bot, plan.parts, plan.corner);
    if (!plan.saved || read.error) return { ...read, others: 0 };
    const blocks = read.cells.filter(cell => cell.name !== 'air'), changed = new Set(blocks.filter(cell => holdsAnother(bot, cell)));
    const knows = blocks.some(cell => seenAt(bot, cell)); // else it has yet to go there
    return { ...read, others: changed.size, cells: blocks.filter(cell => !changed.has(cell) && !(knows && isShutIn(bot, cell))) };
}
// A mend takes a call for each stretch. One that goes on within this long of the last doesn't go round the building again.
const GOES_ON_MS = 5 * 60_000;
const mending = new WeakMap(); // bot -> { name, at }: the mend that isn't finished, and when its last stretch ended
/**
 * Goes and looks at a building that was saved, before it is mended. The bot remembers it whole, and what is gone of it shows
 * what is gone from under that: a hole in the ground is filled before the wall over it is.
 */
async function lookAtDamage(bot, plan) {
    const last = mending.get(bot), began = Date.now();
    if (last?.name === plan.name && began - last.at < GOES_ON_MS) return;
    await lookOver(bot, readForBuilding(bot, plan).cells, cell => (seenAt(bot, cell)?.rememberedAt ?? Infinity) < began);
}
const othersNote = others => (others ? ` ${others} of its spots hold another block than when it was saved, and are left as they are.` : '');

/** `!buildPlan` */
export async function buildPlan(bot, book, name) {
    const plan = book.find(name);
    if (!plan) {
        const known = book.all().map(each => `"${each.name}"`);
        return toolResult('failed', `There is no plan "${planName(name)}" here. ${known.length ? `The plans here: ${known.join(', ')}.` : 'Write one down first with !planBuilding.'}`, 'no_plan');
    }
    const { error } = readForBuilding(bot, plan);
    if (error) return toolResult('failed', `The plan "${plan.name}" can't be built. ${error}`, 'bad_plan');
    if (plan.saved) await lookAtDamage(bot, plan);
    assertActionOwner(bot);
    const { cells } = readForBuilding(bot, plan);
    const { placed, dug, failed, climbed, stopped } = await buildStretch(bot, cells, { by: plan.by });
    assertActionOwner(bot);
    const { cells: all, others } = readForBuilding(bot, plan), now = standing(bot, all); // the ground under a foundation may be in sight only now
    if (plan.saved && now.left.length) mending.set(bot, { name: plan.name, at: Date.now() });
    else mending.delete(bot);
    const steps = climbed.length ? ` What you climbed on still stands: ${some(climbed, step => `${step.name} at ${spot(step)}`)}.` : '';
    if (!now.left.length) return toolResult('ok', `"${plan.name}" is finished: all ${now.blocks} blocks are in place.${placed || dug ? ` Placed ${placed} just now${dug ? ` and dug out ${dug}` : ''}.` : ''}${wetNote(now.wet)}${hiddenNote(now.hidden)}${othersNote(others)}${steps}`, null, { progressed: placed + dug > 0 });
    const did = [placed && `Placed ${placed}`, dug && `dug out ${dug}`].filter(Boolean).join(' and ') || 'Nothing placed';
    const short = shortOf(bot, now.toPlace), again = `!buildPlan("${plan.name}")`;
    const toClear = now.left.length - now.toPlace.length;
    const next = stopped === 'interrupted' ? `Stopped on the way. ${again} goes on.`
        : stopped === 'enough' ? `${again} goes on.`
            : short ? `Get those, then ${again} goes on.`
                : failed.length ? `See to that, then ${again} goes on.` : `${again} goes on.`; // more came in sight as it was built
    return toolResult(placed + dug ? 'partial' : 'failed', `${did}. ${now.placed} of the ${now.blocks} blocks of "${plan.name}" are in place${toClear ? `, and ${toClear} spots are still to be cleared` : ''}.${wetNote(now.wet)}${short}${heldElsewhere(bot, now.toPlace)}`
        + (failed.length ? ` Could not do ${failed.length}: ${some(failed, ({ cell, why }) => `${cell.name} at ${spot(cell)}${why ? ` (${why.replace(/\.$/, '')})` : ''}`)}.${needsClimbing(bot, cells) ? CLIMB : ''}` : '')
        + `${steps} ${next}`, short ? 'missing_items' : 'unfinished', { progressed: placed + dug > 0 });
}

/** `!buildPlans` */
export function buildPlans(bot, book) {
    const plans = book.all();
    if (!plans.length) return 'There are no building plans here. Write one down with !planBuilding.';
    return ['Building plans here:', ...plans.reverse().map(plan => {
        const { cells, error } = readForBuilding(bot, plan);
        if (error) return `- "${plan.name}" at ${spot(plan.corner)}: can't be built. ${error}`;
        const now = standing(bot, cells), unseen = cells.filter(cell => seenAt(bot, cell) === null).length;
        return `- "${plan.name}" at ${spot(plan.corner)}: ${unseen === cells.length ? `${now.blocks} blocks; not seen from here, so go there to know how far it is`
            : now.left.length ? `${now.placed} of ${now.blocks} blocks in place${unseen ? `, ${unseen} spots not seen` : ''}.${shortOf(bot, now.toPlace)}`
                : plan.saved ? `whole when you last saw it, ${now.blocks} blocks; !buildPlan looks at it again and mends it` : `finished, ${now.blocks} blocks`}`;
    })].join('\n');
}

/**
 * The commands.
 * @param {object} book - from createPlanBook
 * @param {object} shelf - from openShelf
 * @returns {{command: object, action: boolean}[]}
 */
export const planCommands = (book, shelf) => [
    { action: false, command: {
        name: '!planBuilding',
        description: 'Write down a building of any size before you build it: a house, a wall, a bridge, a tower. You give it as a few boxes of blocks, and are told what it takes and what you are short of. '
            + `Then !buildPlan builds it. Use it for anything with walls, a roof or a door; for one plain box, !fillBlocks is enough. Don't clear or level the place first: what stands in the way, trees too, is dug out as it is built. The same name writes a plan anew.`,
        params: {
            'name': { type: 'string', description: 'A short name for it, like "hut".' },
            'x': { type: 'int', description: 'x of the plan\'s corner, its 0 0 0' },
            'y': { type: 'int', description: 'y of the corner: the layer the floor goes in. For a floor level with the ground give the ground\'s own y, one below your feet; at your feet\'s y there is a step up to the door' },
            'z': { type: 'int', description: 'z of the corner' },
            'parts': { type: 'string', description: 'The parts, with a semicolon between them, counted from the corner (0 0 0, x to the east, y up, z to the south). Each is a block, its first corner, "to", its last corner, and "walls" (four sides only) or "shell" (four sides, floor and ceiling) if it isn\'t full. '
                + 'A later part takes the place of an earlier one, and air makes an opening. "cobblestone foundation" fills what is open under it on a slope. '
                + 'A block can say how it is turned: stairs face the way they climb, so on the north side of a roof they are facing=south and on the west side facing=east; a door on the south wall is facing=north. '
                + 'Example, a hut with a door to the south: "cobblestone 0 0 0 to 4 0 4; oak_planks 0 1 0 to 4 3 4 walls; oak_slab 0 4 0 to 4 4 4; oak_door[facing=north] 2 1 4; glass 0 2 2; torch 2 1 1"' },
        },
        perform: (agent, name, x, y, z, parts) => planBuilding(agent.bot, book, name, x, y, z, parts, askerOf(agent).soleAsker().by),
    } },
    { action: true, command: {
        name: '!buildPlan',
        everyJob: true, // any job can write a plan down, and is then told to build it with this
        description: `Build a plan written with !planBuilding, up to ${MOST_AT_ONCE} blocks a call, with what is in your bag. It goes on from what stands there, so call it again until it is finished, and after getting what it says is missing.`,
        params: { 'name': { type: 'string', description: 'The plan\'s name.' } },
        perform: asAction('buildPlan', async (agent, name) => {
            // A block that won't go in is passed by here, and a search for a way up to one may take a while: neither is being stuck.
            const letGo = stuckHolder(agent)(agent.bot);
            try { return await buildPlan(agent.bot, book, name); } finally { letGo(); }
        }),
    } },
    { action: false, command: {
        name: '!schematics',
        description: 'List the schematics: whole buildings somebody saved, to build from. Look here first when you are to build a house or anything large, or when a player speaks of a schematic.',
        perform: agent => schematics(agent.bot, shelf),
    } },
    { action: false, command: {
        name: '!planSchematic',
        description: 'Write down a plan of a schematic from !schematics, to stand where you say, and be told what it takes. Then !buildPlan builds it like any other plan.',
        params: {
            'name': { type: 'string', description: 'A short name for the plan, like "house".' },
            'schematic': { type: 'string', description: 'The schematic\'s name.' },
            'x': { type: 'int', description: 'x of its north-west corner, the lowest x' },
            'y': { type: 'int', description: 'y of its lowest layer. For a floor level with the ground give the ground\'s own y, one below your feet' },
            'z': { type: 'int', description: 'z of its north-west corner, the lowest z' },
            'door': { type: 'string', description: 'The side its front door is to be on: north, south, east or west. Leave it out to have it as it was saved.', optional: true, default: '' },
            'materials': { type: 'string', description: 'What to use in place of what, like "oak=spruce, cobblestone=stone_bricks".', optional: true, default: '' },
            'foundation': { type: 'string', description: 'A block to fill what is open under it on a slope, like "cobblestone".', optional: true, default: '' },
        },
        perform: (agent, name, schematic, x, y, z, door, materials, foundation) => planSchematic(agent.bot, book, shelf, name, schematic, x, y, z, { door, materials, foundation }, askerOf(agent).soleAsker().by),
    } },
    { action: true, command: {
        name: '!saveBuilding',
        description: 'Save a building that stands in the world as a schematic: you go there by yourself, walk round it and through it, look at all of it, and write it to a file. After that it can be built again anywhere, and mended where it stands. Use it when a player asks you to save, copy or remember a building, or wants one just like it.',
        params: {
            'name': { type: 'string', description: 'A short name for it, like "lake house".' },
            'x': { type: 'int', description: 'x of any block of the building, as the one the player looks at' },
            'y': { type: 'int', description: 'y of that block' },
            'z': { type: 'int', description: 'z of that block' },
            'corner': { type: 'string', description: 'Only when the building\'s ends were told to you, or a save took in too much or too little: x, y and z of the corner opposite to the first, like "120 75 -40". The first three are the other corner then.', optional: true, default: '' },
            'replace': { type: 'boolean', description: 'Whether to write over an earlier save of that name. The earlier one is gone then, so only when it is no longer wanted.', optional: true, default: false },
        },
        perform: asAction('saveBuilding', async (agent, name, x, y, z, corner, replace) => {
            const numbers = String(corner ?? '').match(/-?\d+(\.\d+)?/g)?.map(number => Math.floor(Number(number))) ?? [];
            if (numbers.length && numbers.length !== 3) return toolResult('failed', `Nothing saved. Can't read the corner "${corner}". Give x, y and z.`, 'bad_args');
            const to = numbers.length ? { x: numbers[0], y: numbers[1], z: numbers[2] } : null, letGo = stuckHolder(agent)(agent.bot);
            try { return await saveBuilding(agent.bot, book, shelf, name, { x, y, z }, { to, replace }, askerOf(agent).soleAsker().by); } finally { letGo(); }
        }),
    } },
    { action: false, command: {
        name: '!buildPlans',
        description: 'List the building plans written down here, how far each is and what it still takes.',
        perform: agent => buildPlans(agent.bot, book),
    } },
];
