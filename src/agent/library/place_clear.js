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
// A bot standing beside the cell can reach into it too: off the middle of its own cell, in a stream that pushes
// it, say, its side is a little way into the cell the block goes in, and the server refuses that as well. No
// jump clears it. A player shuffles back, and so does the placing: it walks the bot toward the middle of its own
// cell, with whichever key takes it most nearly that way as it faces, until its body is out of the cell, and
// goes ahead then.
//
// And a bot in water can have its head up in the cell: a hole over it that a lake runs in by, which it means to shut.
// Waiting for its feet to clear that cell takes it up through the hole, and the block then shuts it out in the lake.
// It sinks back under the hole, and shuts it from below; if it can't, the placing fails and the block stays in hand.
//
// On Java the click goes out the moment the look is done, but mineflayer's look first turns to the very middle
// of the face clicked, and fair play turns the head no faster than a player can (turn_speed.js). Looking
// straight down, as a bot building a pillar does, the middle of the face below is often round the other way in
// yaw, a long turn by the measure of a player's mouse though the view hardly moves, and the click went out most
// of a second after the placing went ahead, with the feet back down in the cell. The server refused it. A
// player looking straight down doesn't aim at the middle of the block under them: it is under the crosshair
// already, and they click it. So a pillar's placing looks straight down while it waits, and when it goes ahead
// with the face it means to click under the crosshair, it clicks there, at once, with no turn first. Only where
// the crosshair is somewhere else does it turn to the face as before. And it waits for the face to be under the
// crosshair, as well as for the feet to clear the cell, so the look down is done before it clicks. That covers
// a bot dropping onto the cell from above too, a step down that lands where the next block goes: let go at
// once, its placing turned to the face as it fell, and the click went out with the bot landed in the cell.
//
// The plugin also has every placing keep to what is in the bot's hand (place_in_hand.js): a click whose look
// outlasted the hand's change of item never goes out.
import { Vec3 } from 'vec3';
import { placeInHand, BEDROCK_HALVES, JAVA_HALVES } from './place_in_hand.js';

// How far above the top of the cell the feet must be: the server can be a tick or so behind the bot.
const CLEARANCE = 0.08;
// Game ticks from going ahead with a placing to its click going out, unless the loader says otherwise: Java's,
// none, for a click at the crosshair (above).
const CLICK_LAG_TICKS = 0;
// How the game moves a body in the air each tick: its rise is added to it, then gravity and drag act on the rise.
const GRAVITY = 0.08, DRAG = 0.98;
// The longest a placing waits for the bot to clear the cell: the rest of one jump and the whole of the next.
const MAX_WAIT_MS = 1500;
// How far clear of the cell's side a body standing beside it must be, and the longest a placing waits for the
// bot to step back that far.
const SIDE_CLEARANCE = 0.05, STEP_BACK_MS = 1000;
const SINK_MS = 1500; // the longest it waits for a swimming bot to sink out of a cell over it
// A player's body, as the game measures it: 0.6 blocks across, 1.8 tall.
const HALF_WIDTH = 0.3, HEIGHT = 1.8;
// How far a player reaches to place a block, as mineflayer's ray from the eye measures it.
const REACH = 4.5;

/** Does the bot's body, standing at `feet`, reach into this cell? */
export function bodyInCell(feet, cell) {
    return feet.x + HALF_WIDTH > cell.x && feet.x - HALF_WIDTH < cell.x + 1
        && feet.z + HALF_WIDTH > cell.z && feet.z - HALF_WIDTH < cell.z + 1
        && feet.y + HEIGHT > cell.y && feet.y < cell.y + 1;
}

/** Is the bot's body, standing at `feet`, over or under this cell, overlapping its column? */
export function bodyOverCell(feet, cell) {
    return feet.x + HALF_WIDTH > cell.x && feet.x - HALF_WIDTH < cell.x + 1
        && feet.z + HALF_WIDTH > cell.z && feet.z - HALF_WIDTH < cell.z + 1;
}

/** Is the bot, standing at `feet` in another column, close enough to this cell for its side to be in it? */
export function reachesIn(feet, cell) {
    if (Math.floor(feet.x) === cell.x && Math.floor(feet.z) === cell.z) return false;
    const half = HALF_WIDTH + SIDE_CLEARANCE;
    return feet.x + half > cell.x && feet.x - half < cell.x + 1 && feet.z + half > cell.z && feet.z - half < cell.z + 1
        && feet.y + HEIGHT > cell.y && feet.y < cell.y + 1;
}

/** The movement key that takes a bot facing `yaw` most nearly along (dx, dz). */
export function keyToward(yaw, dx, dz) {
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const ways = { forward: [-sin, -cos], back: [sin, cos], left: [-cos, sin], right: [cos, -sin] };
    const along = key => ways[key][0] * dx + ways[key][1] * dz;
    return Object.keys(ways).reduce((best, key) => (along(key) > along(best) ? key : best));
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
export function placeClearWith(options = {}) {
    return bot => placeClear(bot, options);
}

/**
 * Is the face of `referenceBlock` that `faceVector` points out of under the bot's crosshair, within reach?
 * @returns {Vec3|null} the point on it the crosshair is on, from the block's corner
 */
export function faceAtCrosshair(bot, referenceBlock, faceVector) {
    let hit = null;
    try { hit = bot.blockAtCursor?.(REACH); } catch { return null; }
    if (!hit?.position?.equals?.(referenceBlock.position) || !hit.intersect) return null;
    const face = hit.intersect.minus(referenceBlock.position);
    const along = (d, v) => d === 1 ? Math.abs(v - 1) < 1e-6 : d === -1 ? Math.abs(v) < 1e-6 : v > -1e-6 && v < 1 + 1e-6;
    return along(faceVector.x, face.x) && along(faceVector.y, face.y) && along(faceVector.z, face.z) ? face : null;
}

/**
 * Has the bot's placeBlock wait, in mid-jump, until its feet are clear of the cell the block goes in.
 * A mineflayer plugin: `bot.loadPlugin(placeClear)`, with Java's click lag.
 * @param {object} [options]
 * @param {number} [options.clickLagTicks] - game ticks from asking mineflayer to place to its click going out
 * @param {boolean} [options.clickAtCrosshair] - click the face where the crosshair is on it, without a turn first;
 *   only where the placing can be told not to look (mineflayer's `forceLook: 'ignore'`), which is Java's
 */
export function placeClear(bot, { clickLagTicks = CLICK_LAG_TICKS, clickAtCrosshair = true } = {}) {
    const place = bot.placeBlock?.bind(bot);
    if (!place) return;
    placeInHand(bot, { halves: clickAtCrosshair ? JAVA_HALVES : BEDROCK_HALVES, canSkipLook: clickAtCrosshair });
    const tick = () => new Promise(resolve => bot.once('physicsTick', resolve));
    // Walks a bot standing beside the cell back toward the middle of its own, until its body is out of the cell.
    const stepBack = async (entity, cell) => {
        const until = Date.now() + STEP_BACK_MS, held = bot.heldItem?.type ?? null;
        let key = null;
        try {
            while (Date.now() < until && bot.entity === entity && entity.onGround && reachesIn(entity.position, cell)) {
                const p = entity.position;
                const next = keyToward(entity.yaw ?? 0, Math.floor(p.x) + 0.5 - p.x, Math.floor(p.z) + 0.5 - p.z);
                if (next !== key) {
                    if (key) bot.setControlState(key, false);
                    bot.setControlState(key = next, true);
                }
                await tick();
            }
        } finally {
            if (key) bot.setControlState(key, false);
        }
        if ((bot.heldItem?.type ?? null) !== held) throw new Error('The block to place is no longer in hand');
    };
    // Places into a hole over a swimming bot, from under it: down first, and held down until the block is in.
    const placeFromUnder = async (entity, cell, put) => {
        const until = Date.now() + SINK_MS, held = bot.heldItem?.type ?? null;
        const sink = () => { bot.setControlState('jump', false); bot.setControlState('sneak', true); };
        try {
            while (bodyInCell(entity.position, cell)) {
                if (bot.entity !== entity || Date.now() >= until || entity.position.y >= cell.y) throw new Error('The bot is in the hole it means to shut');
                sink();
                await tick();
            }
            if ((bot.heldItem?.type ?? null) !== held) throw new Error('The block to place is no longer in hand');
            sink();
            return await put();
        } finally {
            bot.setControlState('sneak', false);
        }
    };
    bot.placeBlock = async function (referenceBlock, faceVector, ...rest) {
        const entity = bot.entity;
        const cell = referenceBlock?.position && faceVector ? referenceBlock.position.plus(new Vec3(faceVector.x, faceVector.y, faceVector.z)) : null;
        if (cell && entity?.position && entity.onGround && typeof bot.setControlState === 'function' && reachesIn(entity.position, cell)) await stepBack(entity, cell);
        if (cell && faceVector.y !== 1 && entity?.isInWater && typeof bot.setControlState === 'function' && entity.position.y < cell.y && bodyInCell(entity.position, cell))
            return placeFromUnder(entity, cell, () => place(referenceBlock, faceVector, ...rest));
        // A pillar's block, on top of the one under the feet, clicked where the crosshair is (above).
        const atCrosshair = faceVector?.y === 1 && clickAtCrosshair && typeof bot._placeBlockWithOptions === 'function';
        const inCell = cell && entity?.position && (!entity.onGround || faceVector.y === 1) && bodyInCell(entity.position, cell);
        const droppingOnto = atCrosshair && cell && entity?.position && !entity.onGround && entity.position.y >= cell.y && bodyOverCell(entity.position, cell);
        if (inCell || droppingOnto) {
            // The point the placing will click: the middle of the face clicked.
            const point = referenceBlock.position.offset(0.5 + faceVector.x * 0.5, 0.5 + faceVector.y * 0.5, 0.5 + faceVector.z * 0.5);
            // Straight down, the way the bot is turning to jump anyway (turn_speed.js), has the top of the block
            // under it under the crosshair. Anything else, the face itself.
            if (atCrosshair && typeof bot.look === 'function') Promise.resolve(bot.look(entity.yaw, -Math.PI / 2, true)).catch(() => {});
            else if (typeof bot.lookAt === 'function') Promise.resolve(bot.lookAt(point, true)).catch(() => {});
            const top = cell.y + 1 + CLEARANCE;
            const clearByClick = () => feetAfter(entity.position.y, entity.velocity?.y ?? 0, clickLagTicks) >= top;
            const until = Date.now() + MAX_WAIT_MS;
            const held = bot.heldItem?.type ?? null;
            let sighted = null;
            const ready = () => clearByClick() && (!atCrosshair || (sighted = faceAtCrosshair(bot, referenceBlock, faceVector)));
            while (Date.now() < until && bot.entity === entity && !ready()) await tick();
            if ((bot.heldItem?.type ?? null) !== held) throw new Error('The block to place is no longer in hand');
            if (sighted) return bot._placeBlockWithOptions(referenceBlock, faceVector, { swingArm: 'right', forceLook: 'ignore', delta: sighted });
        }
        return place(referenceBlock, faceVector, ...rest);
    };
}
