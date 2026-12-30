// SPDX-License-Identifier: CC0-1.0
// What the pathfinder asks as it plans a route, each at a point (docs/framework.md): what is in a cell, which steps
// lead on from it, whether a block may be dug on the way, where the mobs stand, and what a place costs to walk through.
//
// Every route search, by every skill, plugin and piece of generated code, asks these of the pathfinder's `Movements`
// class, on an object the caller made for that search. So the methods are stood in for on the class, once for the
// process, when this file is loaded, and each call asks at the point of the bot the search is for. A module stands
// there and never puts anything on the class itself. A bot no kernel knows, and one whose modules stand nowhere here,
// gets the library's own answers.
//
// All of it is answered at once, and asked thousands of times a second: what stands here is short. Each is handed the
// movements the search runs with first, then what the library's method is handed.
//
// ---- What a place costs ----
//
// A player who saw pillagers by a tower walks round it the next time they pass, and doesn't walk into the
// spot a skeleton kept shooting from. The pathfinder knows nothing of that: it prices a step by the
// blocks, so its route goes straight through. This module lets a feature put a price on places, per bot,
// and every route search for that bot pays it, whichever skill, plugin or piece of generated code asked
// for the route.
//
// **Only steps that go deeper pay.** A place is priced as a slope: so much at its middle, less toward its
// edge, nothing outside. A step pays by how much the price rises from where it starts to where it ends, and
// a step that keeps level or goes down the slope pays nothing. So:
//   - a route that crosses a place pays for going in as far as it goes, once, and leaving is free;
//   - a bot standing inside one can always walk out, at the price of plain ground. Priced the obvious way,
//     by where a step ends, every step inside costs more, a big enough price drops the step altogether
//     (the pathfinder leaves out a step that costs over 100), and a bot that found itself inside had no
//     way out;
//   - a goal inside one is still reached; the route only comes in from the cheapest side.
// The price is added to the step's cost, never a reason to leave a step out, so nothing a route could do
// before becomes impossible: places bend routes, they don't wall them off.
//
// ---- What a route is built with ----
//
// The library builds a bridge or a pillar out of dirt and cobblestone. Mined where there is neither, in the Nether and
// deep down, the bag fills with rock that is as good for it and that nothing else in the bag wants: that goes too, once
// the dirt and cobblestone are gone (`JUNK_BLOCKS`). Never planks, glass or whatever else a bot collects on purpose
// (the library's `scaffoldWithBuildingBlocks`, which stays off), and never what it is collecting now: the library
// leaves out what is in `bot.reserved_blocks` whichever list it is on.
import pf from 'mineflayer-pathfinder';
import { ask, definePipeline, defineSlot, kernelOf, run } from '../framework/index.js';
import { stepsUpToDoors } from './door_steps.js';
import { mayClimbOn } from './trip_way.js';

const asked = (name, about, bands) => definePipeline({ name, about, bands, sync: true });

/**
 * What the pathfinder takes to be in a cell: `(read, movements, pos, dx, dy, dz) => block`, the cell that far from
 * `pos`, with what the library works out of it (whether it can be walked through, stood on, climbed). `read` is the
 * library's own answer, `(movements, pos, dx, dy, dz) => block`.
 *
 * A slot and no pipeline: there is one belief about the world to plan over, and a search reads some hundred thousand
 * cells. Routing answers, with what the bot's legs believe is there. With no answer it is the loaded block.
 */
export const ROUTE_CELLS = defineSlot({ name: 'route_cells', about: 'What a route search takes to be in a cell' });

/**
 * `(movements, node) => moves`: the steps a route may take from a cell, with what each costs. What places cost is
 * added to what comes out of it.
 * - `legs`: which steps the bot's legs add, leave out and price.
 */
export const ROUTE_STEPS = asked('route_steps', 'Lists the steps from a cell for a route search', ['legs']);

/**
 * `(movements, block) => boolean`: whether a route may dig this block. Collecting asks it too, of every block it might
 * take.
 * - `legs`: the rules of the bot's legs while they plan.
 * - `protect`: whether the block is someone's (good-neighbor rules), asked once the library would dig it.
 * - `lava`: not a block the bot put in a hole against lava (threat reflexes).
 */
export const ROUTE_DIG = asked('route_dig', 'Says whether a route may dig a block', ['legs', 'protect', 'lava']);

/**
 * `(movements) => void`: notes where the mobs stand, which a route costs more to pass through.
 * - `legs`: only the mobs the bot knows of.
 */
export const ROUTE_MOBS = asked('route_mobs', 'Notes where mobs stand for a route search', ['legs']);

/**
 * Whether a route, or a reflex that has to get clear of something, may count on sprinting: `() => boolean`. While it may
 * not, the search and the walk go as they do for movements with `allowSprinting` off: no jump is planned that only a
 * sprint carries across, and sprint is not pressed.
 * Fair play answers, for a bot too hungry to sprint. With no answer it is as the caller's movements say, and an answer
 * never lets a walk sprint that they keep at a walk.
 */
export const ROUTE_SPRINT = defineSlot({ name: 'route_sprint', about: 'Whether a route or a reflex may count on sprinting' });

/**
 * `(x, y, z) => number`: what a cell costs the bot to be in, by its whole-block coordinates, 0 with nobody asking
 * anything. See "What a place costs".
 * - `sum`: each source adds its own to the rest (`addPlaceCosts`).
 */
export const PLACE_PRICE = asked('place_price', 'Says what a place costs to walk through', ['sum']);

const proto = pf.Movements.prototype;
const library = { getBlock: proto.getBlock, getNeighbors: proto.getNeighbors, safeToBreak: proto.safeToBreak,
    updateCollisionIndex: proto.updateCollisionIndex, scaffoldingItemIds: proto.scaffoldingItemIds };
const readBlock = (movements, pos, dx, dy, dz) => library.getBlock.call(movements, pos, dx, dy, dz);
const mayDig = (movements, block) => library.safeToBreak.call(movements, block);
const noteMobs = movements => library.updateCollisionIndex.call(movements);
const free = () => 0;

/** The steps the library itself offers from a cell, before any module's say: for a record of why a walk stalled. */
export const librarySteps = (movements, node) => library.getNeighbors.call(movements, node);

/** Those, and the step up into a doorway (door_steps.js). */
const stepsFrom = (movements, node) => [...librarySteps(movements, node), ...stepsUpToDoors(movements, node)];

// While the steps from a cell are listed, some two hundred cells are read for them: who answers `ROUTE_CELLS` is asked
// once for them all.
let listing = null, listingCells = null;

proto.getBlock = function (pos, dx, dy, dz) {
    const cells = this === listing ? listingCells : ask(this.bot, ROUTE_CELLS);
    return cells ? cells(readBlock, this, pos, dx, dy, dz) : readBlock(this, pos, dx, dy, dz);
};
proto.safeToBreak = function (block) { return run(this.bot, ROUTE_DIG, mayDig, this, block); };
proto.updateCollisionIndex = function () { return run(this.bot, ROUTE_MOBS, noteMobs, this); };
// A field of the library's and no method: each movements keeps what its caller set, and what is read is that and the
// answer both, by the search for a step and by the walk for a key.
const SPRINTS = Symbol('allowSprinting');
Object.defineProperty(proto, 'allowSprinting', {
    configurable: true,
    get() { return this[SPRINTS] !== false && (ask(this.bot, ROUTE_SPRINT)?.() ?? true); },
    set(value) { this[SPRINTS] = Boolean(value); },
});
/** What a route is also built with, after the movements' own blocks, in the order they are used. */
export const JUNK_BLOCKS = ['netherrack', 'cobbled_deepslate', 'blackstone', 'basalt', 'tuff'];
const junkIds = new WeakMap(); // each game data's, of the ones its version has
function junkOf(registry) {
    if (!junkIds.has(registry)) junkIds.set(registry, JUNK_BLOCKS.map(name => registry.itemsByName[name]?.id).filter(id => id !== undefined));
    return junkIds.get(registry);
}
// The one list the search counts what is in the bag by and the walk places from.
proto.scaffoldingItemIds = function () {
    const ids = library.scaffoldingItemIds.call(this), first = this.scafoldingBlocks;
    if (!first.length) return ids; // movements that may not build
    return [...new Set([...first, ...junkOf(this.bot.registry), ...ids])].filter(id => mayClimbOn(this.bot, id));
};
proto.getNeighbors = function (node) {
    let moves;
    listing = this;
    listingCells = ask(this.bot, ROUTE_CELLS);
    try { moves = run(this.bot, ROUTE_STEPS, stepsFrom, this, node); } finally { listing = listingCells = null; }
    if (!kernelOf(this.bot) || unpriced.has(this)) return moves;
    // Each step pays what the price of places rises by along it.
    const price = at => run(this.bot, PLACE_PRICE, free, at.x, at.y, at.z);
    const here = price(node);
    for (const move of moves) {
        const rise = price(move) - here;
        if (rise > 0) move.cost += rise;
    }
    return moves;
};

/**
 * Prices places for every route the module's bot plans, for as long as what `ctx` stands for lasts.
 * @param {object} ctx - a module's context
 * @param {{priceAt: (x: number, y: number, z: number) => number}} source - what a cell costs to be in, by
 *   its whole-block coordinates: 0 outside every place, more toward the middle of one. Asked many times a
 *   search, so it must be quick
 */
export function addPlaceCosts(ctx, source) {
    if (typeof source?.priceAt !== 'function') throw new Error('addPlaceCosts needs a source with priceAt(x, y, z)');
    ctx.intercept(PLACE_PRICE, 'sum', (rest, x, y, z) => rest(x, y, z) + (source.priceAt(x, y, z) || 0));
}

const unpriced = new WeakSet(); // movements whose searches only ask whether there is a way, and pay no place's price

/**
 * Marks movements whose route searches pay no place's price: for a search that only asks whether there is
 * a way. No price changes that answer, and a goal in the middle of a place takes a priced search many
 * times as many steps to reach: every step toward it costs more than the search expects, so it tries the
 * ground all round first.
 * @param {object} movements - the pathfinder's `Movements` a search is run with
 * @returns {object} the same movements
 */
export function searchUnpriced(movements) {
    unpriced.add(movements);
    return movements;
}

/** Whether a route search with these movements only asks whether there is a way (searchUnpriced), and is not walked. */
export const onlyAsks = movements => unpriced.has(movements);

/** What a cell costs one bot to be in, from all its sources: 0 where nothing is priced. */
export const placeCostAt = (bot, x, y, z) => run(bot, PLACE_PRICE, free, Math.floor(x), Math.floor(y), Math.floor(z));
