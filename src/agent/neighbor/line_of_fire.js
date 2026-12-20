// SPDX-License-Identifier: CC0-1.0
// What an arrow let go now would hit first: the path it flies, tick by tick, as the game moves it.
//
// A decent player doesn't loose an arrow with another player, or someone's pet, in the way. The rule for whom
// the bot may hit (mobs.js) is enforced at a swing by `bot.attack`; an arrow is let go by `deactivateItem` and
// hits whatever it meets on its way, so that is guarded by where it would fly (enforce.js, guardShots). This
// file is plain geometry, handed the bot's aim, the mobs round it and a way to ask whether a cell is solid.
//
// The game's numbers: an arrow leaves at three blocks a tick at full draw (a draw of a second), less for a
// shorter one; each tick it moves, then slows by 1% and falls by 0.05. It hits a mob whose box, grown by 0.3
// on every side, its path for that tick crosses, and stops at the first solid block.

const ARROW_SPEED = 3;
const GRAVITY = 0.05;
const DRAG = 0.99;
const REACH = 0.3;
const MAX_TICKS = 100;

/**
 * How hard a bow drawn this long throws its arrow, as the game works it out: nothing under a tenth of a
 * second's draw, full power at a second.
 * @param {number} drawMs
 * @returns {number} the speed the arrow leaves at, in blocks a tick
 */
export function arrowSpeed(drawMs) {
    const f = Math.max(0, drawMs) / 1000;
    const power = Math.min(1, (f * f + f * 2) / 3);
    return power < 0.1 ? 0 : power * ARROW_SPEED;
}

/**
 * The first mob an arrow would hit, or null when it would hit none before a block or the end of its flight.
 * @param {object} options
 * @param {{x: number, y: number, z: number}} options.from - where the arrow starts (the bot's eye)
 * @param {number} options.yaw - the bot's yaw, as mineflayer keeps it (0 faces -z, increasing to the west)
 * @param {number} options.pitch - the bot's pitch (positive looks up)
 * @param {number} options.speed - blocks a tick (arrowSpeed)
 * @param {object[]} options.entities - the mobs and players to test, each with `position`, `width`, `height`
 * @param {(x: number, y: number, z: number) => boolean} options.solidAt - does a solid block fill this cell
 * @returns {object|null}
 */
export function firstHit({ from, yaw, pitch, speed, entities, solidAt }) {
    if (!(speed > 0)) return null;
    let x = from.x, y = from.y, z = from.z;
    let vx = -Math.sin(yaw) * Math.cos(pitch) * speed;
    let vy = Math.sin(pitch) * speed;
    let vz = -Math.cos(yaw) * Math.cos(pitch) * speed;
    for (let tick = 0; tick < MAX_TICKS; tick++) {
        const nx = x + vx, ny = y + vy, nz = z + vz;
        // Where the path meets a block this tick, it ends there, and only what is before it can be hit.
        const blockedAt = firstSolid(x, y, z, nx, ny, nz, solidAt);
        const end = blockedAt ?? 1;
        let best = null, bestAt = Infinity;
        for (const entity of entities) {
            const at = segmentEntersBox(x, y, z, nx, ny, nz, boxOf(entity));
            if (at !== null && at <= end && at < bestAt) { best = entity; bestAt = at; }
        }
        if (best) return best;
        if (blockedAt !== null) return null;
        x = nx; y = ny; z = nz;
        vx *= DRAG; vy = vy * DRAG - GRAVITY; vz *= DRAG;
        if (y < -128) return null;
    }
    return null;
}

/** A mob's box, grown as an arrow's hit test grows it. */
function boxOf(entity) {
    const half = (entity.width ?? 0.6) / 2 + REACH;
    const p = entity.position;
    return { minX: p.x - half, maxX: p.x + half, minY: p.y - REACH, maxY: p.y + (entity.height ?? 1.8) + REACH, minZ: p.z - half, maxZ: p.z + half };
}

/**
 * Where along the segment (0 at its start, 1 at its end) it first enters the box, or null if it misses it.
 * The slab method: the part of the segment inside each pair of planes, overlapped.
 */
function segmentEntersBox(x0, y0, z0, x1, y1, z1, box) {
    let enter = 0, leave = 1;
    for (const [a, b, min, max] of [[x0, x1, box.minX, box.maxX], [y0, y1, box.minY, box.maxY], [z0, z1, box.minZ, box.maxZ]]) {
        const d = b - a;
        if (Math.abs(d) < 1e-9) {
            if (a < min || a > max) return null;
            continue;
        }
        let t0 = (min - a) / d, t1 = (max - a) / d;
        if (t0 > t1) [t0, t1] = [t1, t0];
        enter = Math.max(enter, t0);
        leave = Math.min(leave, t1);
        if (enter > leave) return null;
    }
    return enter;
}

/** Where along the segment it first reaches a solid cell, sampled every tenth of a block, or null. */
function firstSolid(x0, y0, z0, x1, y1, z1, solidAt) {
    const length = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const steps = Math.max(1, Math.ceil(length / 0.1));
    for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        if (solidAt(Math.floor(x0 + (x1 - x0) * t), Math.floor(y0 + (y1 - y0) * t), Math.floor(z0 + (z1 - z0) * t))) return t;
    }
    return null;
}
