// SPDX-License-Identifier: CC0-1.0
// Where the crosshair goes to dig a block.
//
// mineflayer turns to the middle of a block (or of one of its sides) before it digs it. A player doesn't: they
// move the crosshair just onto the block, at whatever part of it is nearest to where they were looking. With
// the head turning at a player's speed (turn_speed.js), the difference is most of the time a dig takes: a
// staircase dug up through deepslate turns from the block overhead to the middle of the next step's head
// block and then to its feet, about two hundred degrees for three blocks, more than a second, at every step
// of a climb of a hundred steps. The bot ran out of time a few blocks short of the top.
//
// So a dig the pathfinder asks for (it asks with forceLook true and no face) first turns to the nearest point
// of a side of the block the bot can see, a little in from its edges, and the dig is then started on that
// side, with no further turn: the crosshair is on it already. A block with no side in view this way is dug as
// mineflayer digs it.

import Vec3 from 'vec3';

// How far in from a side's edges the crosshair goes, so that it is on the block and not on its outline.
const INSET = 0.08;
// Points tried along each edge of a side; the nearest of them to the crosshair is taken.
const GRID = 9;
// The sides of a box, as the outward normal of each.
const NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

/** The way the bot faces, from mineflayer's yaw and pitch. */
export function facingOf(yaw, pitch) {
    return new Vec3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
}

/**
 * Points on the sides of a box that face the eye, nearest first by the angle from the way it faces.
 * @param {Vec3} eye
 * @param {Vec3} facing - a unit vector
 * @param {number[]} box - [x0, y0, z0, x1, y1, z1] in world coordinates
 * @returns {{point: Vec3, normal: Vec3, angle: number}[]}
 */
export function aimPoints(eye, facing, box) {
    const [x0, y0, z0, x1, y1, z1] = box;
    const low = [x0, y0, z0], high = [x1, y1, z1], at = [eye.x, eye.y, eye.z];
    const points = [];
    for (const normal of NORMALS) {
        const axis = normal.findIndex(n => n !== 0);
        const plane = normal[axis] > 0 ? high[axis] : low[axis];
        // A side faces the eye when the eye is outside the box on that side's side.
        if (normal[axis] > 0 ? at[axis] <= plane : at[axis] >= plane) continue;
        const [u, v] = [0, 1, 2].filter(a => a !== axis);
        for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) {
            const p = [0, 0, 0];
            p[axis] = plane;
            p[u] = low[u] + INSET + (high[u] - low[u] - 2 * INSET) * i / (GRID - 1);
            p[v] = low[v] + INSET + (high[v] - low[v] - 2 * INSET) * j / (GRID - 1);
            const to = new Vec3(p[0] - eye.x, p[1] - eye.y, p[2] - eye.z);
            const length = to.norm();
            if (length < 1e-6) continue;
            const cos = Math.max(-1, Math.min(1, to.dot(facing) / length));
            points.push({ point: new Vec3(p[0], p[1], p[2]), normal: new Vec3(...normal), angle: Math.acos(cos) });
        }
    }
    return points.sort((a, b) => a.angle - b.angle);
}

/** The block's box in world coordinates: the union of its shapes, or the whole cell. */
function boxOf(block) {
    const { x, y, z } = block.position;
    const shapes = block.shapes?.length ? block.shapes : [[0, 0, 0, 1, 1, 1]];
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const s of shapes) for (let i = 0; i < 3; i++) {
        box[i] = Math.min(box[i], s[i]);
        box[i + 3] = Math.max(box[i + 3], s[i + 3]);
    }
    return [x + box[0], y + box[1], z + box[2], x + box[3], y + box[4], z + box[5]];
}

/**
 * Wraps bot.dig so a dig asked for with a forced look and no side aims as a player does. Install it before
 * anything else wraps dig (the reach guard), so their checks come first and this is the last turn before the
 * dig begins. Once per bot.
 * @param {object} bot - after its plugins are loaded
 */
export function installDigAim(bot) {
    if (!bot || typeof bot.dig !== 'function' || bot.fairPlayDigAim) return;
    bot.fairPlayDigAim = true;
    const original = bot.dig;

    // The nearest point the eye has a clear line to, on a side of the block that faces it, or null.
    function aimAt(block) {
        const entity = bot.entity;
        if (!entity?.position || typeof bot.world?.raycast !== 'function') return null;
        const eye = entity.position.offset(0, entity.eyeHeight ?? 1.62, 0);
        const facing = facingOf(entity.yaw, entity.pitch);
        const tried = aimPoints(eye, facing, boxOf(block));
        // A few of the nearest, for one hidden behind another block; past that, mineflayer's own way.
        for (const aim of tried.slice(0, 12)) {
            const to = aim.point.minus(eye);
            const hit = bot.world.raycast(eye, to.normalize(), to.norm() + 0.05);
            if (hit?.position?.equals(block.position)) return aim;
        }
        return null;
    }

    bot.dig = async function (block, forceLook, digFace) {
        const plain = forceLook === true && (digFace === undefined || digFace === 'auto');
        const aim = plain && block?.position ? aimAt(block) : null;
        if (!aim) return await original.call(this, block, forceLook, digFace);
        await bot.lookAt(aim.point, true);
        // mineflayer turns to the middle of the side it is told to dig before it starts. The crosshair is on
        // that side already, so that turn is done: its first look, made before it does anything else, is
        // passed over. It is made at once, before this call returns to its caller.
        const lookAt = bot.lookAt;
        const passOver = async () => { bot.lookAt = lookAt; };
        bot.lookAt = passOver;
        let digging;
        try {
            digging = original.call(this, block, forceLook, aim.normal);
        } finally {
            // Put back at once even if mineflayer made no look (it refused the dig first).
            if (bot.lookAt === passOver) bot.lookAt = lookAt;
        }
        return await digging;
    };
}
