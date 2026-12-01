// SPDX-License-Identifier: CC0-1.0
// Placing a block under itself in mid-jump, on Bedrock.
//
// The pathfinder builds a pillar by jumping and placing a block where its feet were. It places as soon as the
// feet have risen past the bottom of that cell, while the bot's body still fills most of it. A Bedrock server
// won't put a block inside a player, and refuses it: a bot climbing out of a hole was refused hundreds of times a
// trip, planning the same climb each time. A jump carries the feet about a block and a quarter up, so near its
// top the cell is clear for a few game ticks. A player places then.
//
// The pathfinder also asks for the next block of a pillar at the top of the jump that placed the last one,
// before the bot has landed on it. That jump can't clear the next cell; the one after it can, and the pathfinder
// holds the jump key while it builds, so the bot lands and jumps again by itself.
//
// The pathfinder also decides to place as soon as the feet rise above the block below, but equips the block
// first, which on Bedrock takes a few ticks: by the time it asks, the bot has often landed again, in the cell.
// It still holds the jump key, so the next jump clears the cell.
//
// So when a block is to go into a cell the bot's own body is in, and the bot is in mid-jump or the block goes on
// top of the one below (a pillar's, which only a jump makes room for), the placing waits
// for the feet to clear the top of that cell (a little over it, as the server's idea of where the bot is can be
// a tick behind), through a landing and the next jump if need be, and goes ahead then. If that doesn't come in
// time, it goes ahead anyway and the server answers as it would have. Every other placing is left as it was.
import { Vec3 } from 'vec3';

// How far above the top of the cell the feet must be: the server can be a tick or so behind the bot.
const CLEARANCE = 0.08;
// The longest a placing waits for the bot to clear the cell: the rest of one jump and the whole of the next.
const MAX_WAIT_MS = 1500;
// A player's body, as the game measures it: 0.6 blocks across, 1.8 tall.
const HALF_WIDTH = 0.3, HEIGHT = 1.8;

/** Does the bot's body, standing at `feet`, reach into this cell? */
export function bodyInCell(feet, cell) {
    return feet.x + HALF_WIDTH > cell.x && feet.x - HALF_WIDTH < cell.x + 1
        && feet.z + HALF_WIDTH > cell.z && feet.z - HALF_WIDTH < cell.z + 1
        && feet.y + HEIGHT > cell.y && feet.y < cell.y + 1;
}

/**
 * Has the bot's placeBlock wait, in mid-jump, until its feet are clear of the cell the block goes in.
 * A mineflayer plugin: `bot.loadPlugin(placeClear)`.
 */
export function placeClear(bot) {
    const place = bot.placeBlock?.bind(bot);
    if (!place) return;
    const tick = () => new Promise(resolve => bot.once('physicsTick', resolve));
    bot.placeBlock = async function (referenceBlock, faceVector, ...rest) {
        const entity = bot.entity;
        const cell = referenceBlock?.position && faceVector ? referenceBlock.position.plus(new Vec3(faceVector.x, faceVector.y, faceVector.z)) : null;
        if (cell && entity?.position && (!entity.onGround || faceVector.y === 1) && bodyInCell(entity.position, cell)) {
            const until = Date.now() + MAX_WAIT_MS;
            while (Date.now() < until && bot.entity === entity && entity.position.y < cell.y + 1 + CLEARANCE) await tick();
        }
        return place(referenceBlock, faceVector, ...rest);
    };
}
