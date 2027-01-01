// SPDX-License-Identifier: CC0-1.0
// The one block an order names.
//
// What the bot built to stay it leaves standing, whatever it does next. But when it is told outright to break the block
// at 12, 64, -3, and it put that one there on its own idea, it may: a wall in the wrong place, a bed it wants back.
// `!breakBlockAt` is that order, whoever gives it. This keeps which block it is for as long as the order runs, and
// enforce.js asks it at the dig. A walk the order sends the bot on, and code that breaks block after block, name nothing.
import { getCommand } from '../commands/index.js';
import { COMMANDS } from '../commands/points.js';

const cellOf = ({ x, y, z }) => [x, y, z].map(Math.floor).join();

/**
 * @param {object} ctx - the module's context
 * @returns {(block: {position: {x: number, y: number, z: number}}) => boolean} whether the bot is under an order to
 *   break this very block
 */
export function takeNamedBlock(ctx) {
    const command = getCommand('!breakBlockAt');
    let order = null;
    // A new order begins before the one it takes over from has ended.
    const during = perform => async (agent, x, y, z) => {
        const mine = order = { cell: cellOf({ x, y, z }) };
        try { return await perform(agent, x, y, z); } finally { if (order === mine) order = null; }
    };
    const perform = during(command.perform);
    perform.structured = during(command.perform.structured);
    ctx.register(COMMANDS, { ...command, perform }, { action: true, replace: true });
    return block => order !== null && cellOf(block.position) === order.cell;
}
