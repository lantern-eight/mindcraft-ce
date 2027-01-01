// SPDX-License-Identifier: CC0-1.0
// Whether blocks stand on a straight line between two points, by the boxes they really fill. This is what stops an
// arrow, not what stops the eye: leaves and glass are seen through and stop an arrow, and it goes past a fence post, over
// a slab and through an open gate. Plain geometry; the blocks come from whoever asks, so it goes by what they know of.

const CUBE = [[0, 0, 0, 1, 1, 1]];

// The boxes a block fills, each as [x0, y0, z0, x1, y1, z1] from the block's corner. A solid block that doesn't say is a
// whole one.
export const boxesOf = block => (Array.isArray(block.shapes) ? block.shapes : block.boundingBox === 'block' ? CUBE : []);

/**
 * Where along the segment from `a` to `b` (0 at its start, 1 at its end) it first enters the box, or null if it misses
 * it. The slab method: the part of the segment inside each pair of planes, overlapped.
 * @param {{x:number, y:number, z:number}} a
 * @param {{x:number, y:number, z:number}} b
 * @param {number[]} box - [x0, y0, z0, x1, y1, z1]
 */
export function segmentEntersBox(a, b, [x0, y0, z0, x1, y1, z1]) {
    let enter = 0, leave = 1;
    for (const [from, to, min, max] of [[a.x, b.x, x0, x1], [a.y, b.y, y0, y1], [a.z, b.z, z0, z1]]) {
        const d = to - from;
        if (Math.abs(d) < 1e-9) {
            if (from < min || from > max) return null;
            continue;
        }
        let t0 = (min - from) / d, t1 = (max - from) / d;
        if (t0 > t1) [t0, t1] = [t1, t0];
        enter = Math.max(enter, t0);
        leave = Math.min(leave, t1);
        if (enter > leave) return null;
    }
    return enter;
}

/**
 * Whether known blocks stand between two points. Walks the cells the line crosses (the voxel walk of sight.js, much
 * simplified) and asks each one through `blockAt`; the two cells the points are in are left out. A cell the bot
 * doesn't know counts as open.
 * @param {(pos: object) => object|null} blockAt
 */
export function lineBlocked(blockAt, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-6) return false;
    let x = Math.floor(a.x), y = Math.floor(a.y), z = Math.floor(a.z);
    const end = { x: Math.floor(b.x), y: Math.floor(b.y), z: Math.floor(b.z) };
    const stepX = Math.sign(dx), stepY = Math.sign(dy), stepZ = Math.sign(dz);
    const next = (p, d, cell, step) => (step === 0 ? Infinity : ((step > 0 ? cell + 1 : cell) - p) / d);
    let tX = next(a.x, dx, x, stepX), tY = next(a.y, dy, y, stepY), tZ = next(a.z, dz, z, stepZ);
    const deltaX = stepX === 0 ? Infinity : Math.abs(1 / dx), deltaY = stepY === 0 ? Infinity : Math.abs(1 / dy), deltaZ = stepZ === 0 ? Infinity : Math.abs(1 / dz);
    for (let guard = 0; guard < 256; guard++) {
        if (tX <= tY && tX <= tZ) { if (tX > 1) break; x += stepX; tX += deltaX; }
        else if (tY <= tZ) { if (tY > 1) break; y += stepY; tY += deltaY; }
        else { if (tZ > 1) break; z += stepZ; tZ += deltaZ; }
        if (x === end.x && y === end.y && z === end.z) break;
        const block = blockAt({ x, y, z });
        if (block && boxesOf(block).some(([x0, y0, z0, x1, y1, z1]) => segmentEntersBox(a, b, [x + x0, y + y0, z + z0, x + x1, y + y1, z + z1]) !== null)) return true;
    }
    return false;
}
