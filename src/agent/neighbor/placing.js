// SPDX-License-Identifier: CC0-1.0
// Is a block the bot just placed one to keep, or one to take down again?
//
// The bot places blocks for two reasons. Some are to stay: a wall, a floor, a chest, a tower, whatever it was
// asked to make. Others only get it somewhere: the pillar it climbs, the bridge it crosses, the step up a ledge.
// Those it may break again (to climb back down a pillar); the first it must leave alone, like anyone's build.
// Neither the block nor the model says which a placement is: why it was placed does, and that shows in how it
// was placed.
//
//   - A block a module said beforehand it will take down again (`markTemporary`: the lid of a night's shelter, a bed
//     put down to sleep in) is temporary, whoever places it.
//   - Any other block placed by an action (a command, model-written code) is kept, wherever it goes. A tower a player
//     asks for goes up just as a pillar to look round does, a block under the bot's feet at each jump, and
//     nothing tells the two apart; a wrong guess this way round leaves a block standing, never a build broken.
//   - The pathfinder places only to move the bot (pillars, bridges, steps). It places from its own tick, outside
//     every action. Such a block is temporary. It is told by the call, not by the block landing: the block's
//     own update reaches the pathfinder first, which plans again and is no longer placing by the time the
//     placement settles. So the cells it sets out to fill are noted as it asks (notePathfinderPlacing).
//   - Outside every action, a block placed straight under the bot, while its middle is over that cell, holds the
//     bot up: a pillar, or a bridge built leaning out over an edge. It is temporary too.
//   - Everything else is kept.
//
// A tool the bot places and picks up again (a crafting table, a furnace) is kept too: the action that placed it
// may take it back (protect.js), and one left behind stays, as a player's would.
import { actionContext } from '../action_context.js';
import { PLACE_BLOCK, PLACE_BLOCK_WITH_OPTIONS } from '../body/points.js';

const PILLAR_REACH = 2; // how far over a block's bottom the feet can be when the block holds the bot up
const NOTED_MS = 10000; // how long a cell the pathfinder set out to fill stays its own, waiting for the block

const pathfinderCells = new WeakMap(); // bot -> Map(cell key -> when the pathfinder asked for a block there)
const markedCells = new WeakMap();     // bot -> Map(cell key -> when a module said the next block there is temporary)
const keyOf = (x, y, z) => `${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`;

/** Was this cell noted a moment ago, by the pathfinder setting out to fill it or by a module's word? */
function notedIn(cellsOf, bot, cell) {
    const at = cellsOf.get(bot)?.get(keyOf(cell.x, cell.y, cell.z));
    return at !== undefined && Date.now() - at <= NOTED_MS;
}
/** Notes a cell, and lets go of the notes whose time is up. */
function note(cells, x, y, z) {
    const now = Date.now();
    for (const [key, at] of cells) if (now - at > NOTED_MS) cells.delete(key);
    cells.set(keyOf(x, y, z), now);
}

/**
 * Says that the next block the bot places in a cell, within a few seconds, is to be taken down again: asked by a module
 * at the PROTECTOR slot (points.js) just before it places one.
 */
export function markTemporary(bot, cell) {
    if (!markedCells.has(bot)) markedCells.set(bot, new Map());
    note(markedCells.get(bot), cell.x, cell.y, cell.z);
}

/**
 * Notes the cells the pathfinder asks to fill, as it asks, for as long as the module is on: a placement call made
 * while it is placing and outside every action. It stands in the `protect` band of the bot's placing calls
 * (src/agent/body/points.js), so the note is made before the block can land.
 * @param {object} ctx - the module's context
 */
export function notePathfinderPlacing(ctx) {
    const { bot } = ctx;
    const cells = new Map();
    pathfinderCells.set(bot, cells);
    ctx.own(() => { if (pathfinderCells.get(bot) === cells) pathfinderCells.delete(bot); });
    const noteAsked = (next, reference, face, ...rest) => {
        const p = reference?.position;
        if (p && face && !actionContext(bot) && bot.pathfinder?.isBuilding?.()) note(cells, p.x + face.x, p.y + face.y, p.z + face.z);
        return next(reference, face, ...rest);
    };
    for (const point of [PLACE_BLOCK, PLACE_BLOCK_WITH_OPTIONS]) ctx.intercept(point, 'protect', noteAsked);
}

/**
 * @param {object} bot - the mineflayer bot, just after the block was placed
 * @param {{position: {x: number, y: number, z: number}}|null} block - the block that was placed
 * @returns {'kept'|'temporary'}
 */
export function placementKind(bot, block) {
    const cell = block?.position;
    if (!cell) return 'kept';
    if (notedIn(markedCells, bot, cell)) return 'temporary';
    if (actionContext(bot)) return 'kept';
    if (bot?.pathfinder?.isBuilding?.() || notedIn(pathfinderCells, bot, cell)) return 'temporary';
    const feet = bot?.entity?.position;
    if (!feet) return 'kept';
    const x = Math.floor(cell.x), y = Math.floor(cell.y), z = Math.floor(cell.z);
    const under = Math.floor(feet.x) === x && Math.floor(feet.z) === z && feet.y > y && feet.y - y <= PILLAR_REACH;
    return under ? 'temporary' : 'kept';
}
