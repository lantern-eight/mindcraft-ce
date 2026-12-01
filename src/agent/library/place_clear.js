// SPDX-License-Identifier: CC0-1.0
// Placing a block under itself in mid-jump.
//
// The pathfinder builds a pillar by jumping and placing a block where its feet were. It places as soon as the
// feet have risen past the bottom of that cell, while the bot's body still fills most of it. A server won't put
// a block inside a player, on either edition, and refuses it. A jump carries the feet about a block and a
// quarter up, so near its top the cell is clear for a few game ticks. A player places then. Refused, the
// pathfinder plans again at once and asks for the same block in the same jump, while the bot is still in the
// cell: on Bedrock a bot climbing out of a hole was refused hundreds of times a trip, and on Java a bot building
// up a cliff was refused three hundred times in one spot, asking again a few times a second.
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
//
// The click doesn't go out the moment the placing goes ahead: mineflayer's placing first looks at the point it
// clicks, and on Bedrock then waits 120 ms for the look to reach the server, three game ticks or so; on Java the
// click follows the look in about a tick. The feet are clear of the cell for only about four ticks of a jump, so
// a placing let go once they were clear sent its click as the bot came down into the cell again, and was
// refused: over a hundred times a trip at the foot of a cliff on Bedrock. So the placing goes ahead when the jump
// will have carried the feet clear by the time the click goes out, worked out from how fast the bot is rising,
// and the bot looks at the point it will click while it waits, so that the look before the click is already done.
//
// While it waits, the walk can move on: the pathfinder plans again (a block changed nearby), and the next
// route digs the block overhead first, with the pickaxe in hand. A click sent then would place the pickaxe,
// which the server refuses. So a placing whose hand has changed by the time it would go ahead is given up, as
// a player who has switched to their pickaxe doesn't place a block with it.
import { Vec3 } from 'vec3';

// How far above the top of the cell the feet must be: the server can be a tick or so behind the bot.
const CLEARANCE = 0.08;
// Game ticks from going ahead with a placing to its click going out, unless the loader says otherwise: Java's.
const CLICK_LAG_TICKS = 1;
// How the game moves a body in the air each tick: its rise is added to it, then gravity and drag act on the rise.
const GRAVITY = 0.08, DRAG = 0.98;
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

/** Where feet at height `y`, rising `vy` a tick, are `ticks` game ticks on, in the air. */
export function feetAfter(y, vy, ticks) {
    for (let i = 0; i < ticks; i++) {
        y += vy;
        vy = (vy - GRAVITY) * DRAG;
    }
    return y;
}

/**
 * A plugin that has the bot's placeBlock wait, in mid-jump, until its feet are clear of the cell the block goes in.
 * `bot.loadPlugin(placeClearWith({ clickLagTicks: 3 }))`.
 * @param {object} [options]
 * @param {number} [options.clickLagTicks] - game ticks from asking mineflayer to place to its click going out
 */
export function placeClearWith({ clickLagTicks = CLICK_LAG_TICKS } = {}) {
    return bot => placeClear(bot, { clickLagTicks });
}

/**
 * Has the bot's placeBlock wait, in mid-jump, until its feet are clear of the cell the block goes in.
 * A mineflayer plugin: `bot.loadPlugin(placeClear)`, with Java's click lag.
 */
export function placeClear(bot, { clickLagTicks = CLICK_LAG_TICKS } = {}) {
    const place = bot.placeBlock?.bind(bot);
    if (!place) return;
    const tick = () => new Promise(resolve => bot.once('physicsTick', resolve));
    bot.placeBlock = async function (referenceBlock, faceVector, ...rest) {
        const entity = bot.entity;
        const cell = referenceBlock?.position && faceVector ? referenceBlock.position.plus(new Vec3(faceVector.x, faceVector.y, faceVector.z)) : null;
        if (cell && entity?.position && (!entity.onGround || faceVector.y === 1) && bodyInCell(entity.position, cell)) {
            // The point the placing will click: the middle of the face clicked.
            const point = referenceBlock.position.offset(0.5 + faceVector.x * 0.5, 0.5 + faceVector.y * 0.5, 0.5 + faceVector.z * 0.5);
            if (typeof bot.lookAt === 'function') Promise.resolve(bot.lookAt(point, true)).catch(() => {});
            const top = cell.y + 1 + CLEARANCE;
            const clearByClick = () => feetAfter(entity.position.y, entity.velocity?.y ?? 0, clickLagTicks) >= top;
            const until = Date.now() + MAX_WAIT_MS;
            const held = bot.heldItem?.type ?? null;
            while (Date.now() < until && bot.entity === entity && !clearByClick()) await tick();
            if ((bot.heldItem?.type ?? null) !== held) throw new Error('The block to place is no longer in hand');
        }
        return place(referenceBlock, faceVector, ...rest);
    };
}
