// SPDX-License-Identifier: CC0-1.0
// Is a block the bot just placed one to keep, or one to take down again?
//
// The bot places blocks for two reasons. Some are to stay: a wall, a floor, a chest, a tower, whatever it was
// asked to make. Others only get it somewhere: the pillar it climbs, the bridge it crosses, the step up a ledge.
// Those it may break again (to climb back down a pillar); the first it must leave alone, like anyone's build.
// Neither the block nor the model says which a placement is: why it was placed does, and that shows in how it
// was placed.
//
//   - A block placed by an action (a command, model-written code) is kept, wherever it goes. A tower a player
//     asks for goes up just as a pillar to look round does, a block under the bot's feet at each jump, and
//     nothing tells the two apart; a wrong guess this way round leaves a block standing, never a build broken.
//   - The pathfinder places only to move the bot (pillars, bridges, steps). It places from its own tick, outside
//     every action, and it is still marked as placing when the block lands. Such a block is temporary.
//   - Outside every action, a block placed straight under the bot, while its middle is over that cell, holds the
//     bot up: a pillar, or a bridge built leaning out over an edge. It is temporary too.
//   - Everything else is kept.
//
// A tool the bot places and picks up again (a crafting table, a furnace) is kept too: the action that placed it
// may take it back (protect.js), and one left behind stays, as a player's would.
import { actionContext } from '../action_context.js';

const PILLAR_REACH = 2; // how far over a block's bottom the feet can be when the block holds the bot up

/**
 * @param {object} bot - the mineflayer bot, just after the block was placed
 * @param {{position: {x: number, y: number, z: number}}|null} block - the block that was placed
 * @returns {'kept'|'temporary'}
 */
export function placementKind(bot, block) {
    const cell = block?.position;
    if (!cell) return 'kept';
    if (actionContext(bot)) return 'kept';
    if (bot?.pathfinder?.isBuilding?.()) return 'temporary';
    const feet = bot?.entity?.position;
    if (!feet) return 'kept';
    const x = Math.floor(cell.x), y = Math.floor(cell.y), z = Math.floor(cell.z);
    const under = Math.floor(feet.x) === x && Math.floor(feet.z) === z && feet.y > y && feet.y - y <= PILLAR_REACH;
    return under ? 'temporary' : 'kept';
}
