// SPDX-License-Identifier: CC0-1.0
// Keeping a walk off what pricks or burns beside its way.
//
// A route goes past a cactus where there is a block's width to do it in, and that leaves the body a hand's breadth on either
// side. At a sprint round a corner it drifts that far before the head has come round, and a cactus hurts whoever as much as
// touches its cell. A player sees it coming and holds another key for a moment: so do the keys of the walk (turn_speed.js).
//
// What the walk goes straight into is its own doing: a route through a berry bush has no other way.
import { editionOf } from '../edition/index.js';
import { javaNameOfBlock } from '../library/no_ground.js';

// What hurts a body in its cell besides what the edition seam's `hurtsAt` names, by Java's names.
const HURTS_TOO = new Set(['cactus', 'fire', 'soul_fire']);
const HALF_WIDTH = 0.3;
const MARGIN = 0.05;      // of a block, kept from such a cell where that can be had
const AHEAD = [0.5, 1];   // blocks along the heading that are the walk's own way
const TURN = Math.PI / 4; // between one way to hold the keys and the next: eight ways, as a keyboard gives
const TURNS = [0, TURN, -TURN, 2 * TURN, -2 * TURN]; // the ways tried, nearest the heading first
// Of a block a tick: what the keys add on the ground and in the air, at a sprint, and how much of its speed a tick leaves it.
const PUSH = { ground: 0.13, air: 0.026 }, KEEPS = { ground: 0.546, air: 0.91 };

/**
 * How far to turn the keys from a heading, for the next two moves not to touch anything that pricks: 0 where they don't.
 * @param {object} bot
 * @param {number} yaw - the heading
 * @param {{at: function}} blocks - the blocks round the bot (blocks_once.js)
 * @returns {number} in radians, positive to the left
 */
export function turnClear(bot, yaw, blocks) {
    const { position: { x, y, z }, velocity, onGround } = bot.entity, where = onGround ? 'ground' : 'air';
    if (typeof bot.blockAt !== 'function' || !velocity) return 0;
    const pricks = (cx, cz) => [0, 1].some(up => {
        const block = blocks.at(cx, y + 0.01 + up, cz);
        return editionOf(bot.registry).hurtsAt(block) === 'touch' || HURTS_TOO.has(javaNameOfBlock(bot, block));
    });
    const touches = (px, pz, half) => [-half, half].some(dx => [-half, half].some(dz => pricks(px + dx, pz + dz)));
    const isClear = (turn, half) => {
        let px = x, pz = z, vx = velocity.x, vz = velocity.z;
        const pushX = -Math.sin(yaw + turn) * PUSH[where], pushZ = -Math.cos(yaw + turn) * PUSH[where];
        return ![1, 2].some(() => {
            vx += pushX;
            vz += pushZ;
            px += vx;
            pz += vz;
            vx *= KEEPS[where];
            vz *= KEEPS[where];
            return touches(px, pz, half);
        });
    };
    if (isClear(0, HALF_WIDTH + MARGIN) || AHEAD.some(far => pricks(x - Math.sin(yaw) * far, z - Math.cos(yaw) * far))) return 0;
    for (const half of [HALF_WIDTH + MARGIN, HALF_WIDTH]) {
        const turn = TURNS.find(turn => isClear(turn, half));
        if (turn !== undefined) return turn;
    }
    return 0;
}
