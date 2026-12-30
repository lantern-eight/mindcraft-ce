// SPDX-License-Identifier: CC0-1.0
// Which way a player looks, and what is under the cross in the middle of their screen, as somebody beside them would make it
// out: from how their head is turned, along a straight line, over the blocks the one asking knows of.
import { describeDirection } from '../perception/perception.js';
import { viewDirection } from '../perception/sight.js';

export const GAZE_REACH = 32;   // blocks: a head's turn comes in steps of 1.4 degrees on Java, half a block out at this distance
const EYE_HEIGHT = 1.62;
const STEEP = 70 * Math.PI / 180;
const LEVEL = 20 * Math.PI / 180;
const SEEN_THROUGH = new Set(['air', 'cave_air', 'void_air', 'water', 'lava', 'flowing_water', 'flowing_lava', 'bubble_column', 'light', 'light_block', 'structure_void']);
const CUBE = [[0, 0, 0, 1, 1, 1]];
const PLANT = [[0.15, 0, 0.15, 0.85, 0.85, 0.85]]; // a flower, a torch, a rail: nothing to bump into, but there to look at

// What the cross in the middle of the screen goes past, on either edition: nothing there can be clicked or hit.
const PASSED = /^(item|experience_orb|xp_orb|area_effect_cloud|lightning_bolt|marker|\w+_display|eye_of_ender(_signal)?|evoker_fangs|evocation_fang|ominous_item_spawner)$/;

/** Whether a player can look at an entity as they look at a mob: not a dropped item, an orb or an arrow, nor what they ride. */
export const isLookedAt = (entity, by) => entity.type !== 'projectile' && !PASSED.test(entity.name ?? '') && entity.id !== by.id && entity.id !== by.vehicle?.id;

/** A player's eye and the way it looks, or null for one whose head's turn isn't known. */
export function gazeOf(entity) {
    const yaw = entity?.headYaw ?? entity?.yaw, pitch = entity?.pitch;
    if (!entity?.position || !Number.isFinite(yaw) || !Number.isFinite(pitch)) return null;
    const { x, y, z } = entity.position;
    return { eye: { x, y: y + (entity.eyeHeight ?? EYE_HEIGHT), z }, yaw, pitch, along: viewDirection(yaw, pitch) };
}

/** "north", "south-east and down", "straight up". */
export function wayLooked({ pitch, along }) {
    if (Math.abs(pitch) > STEEP) return pitch > 0 ? 'straight up' : 'straight down';
    const { direction } = describeDirection({ x: 0, y: 0, z: 0 }, { x: along.x * 1000, y: 0, z: along.z * 1000 });
    return direction + (pitch > LEVEL ? ' and up' : pitch < -LEVEL ? ' and down' : '');
}

/** How far along the line a box is first met, or null when the line misses it. */
function meets(eye, along, box) {
    let from = 0, to = Infinity;
    for (const [i, axis] of ['x', 'y', 'z'].entries()) {
        const low = box[i] - eye[axis], high = box[i + 3] - eye[axis];
        if (Math.abs(along[axis]) < 1e-9) {
            if (low > 0 || high < 0) return null;
            continue;
        }
        const a = low / along[axis], b = high / along[axis];
        from = Math.max(from, Math.min(a, b));
        to = Math.min(to, Math.max(a, b));
    }
    return from <= to ? from : null;
}

/**
 * The first block on the line, going by `blockAt(x, y, z)`: a block, or null for a cell nothing is known of, which
 * ends the line, since what is in it may be what they look at.
 * @returns {{block: object, x: number, y: number, z: number, distance: number}|null}
 */
export function blockLookedAt({ eye, along }, blockAt, reach = GAZE_REACH) {
    const axes = ['x', 'y', 'z'];
    const cell = Object.fromEntries(axes.map(axis => [axis, Math.floor(eye[axis])]));
    const step = Object.fromEntries(axes.map(axis => [axis, Math.sign(along[axis])]));
    // How far along the line the next wall of a cell is on each axis, and how far apart those walls are.
    const next = Object.fromEntries(axes.map(axis => [axis, step[axis] ? (cell[axis] + (step[axis] > 0 ? 1 : 0) - eye[axis]) / along[axis] : Infinity]));
    const apart = Object.fromEntries(axes.map(axis => [axis, step[axis] ? Math.abs(1 / along[axis]) : Infinity]));
    for (let entered = 0; entered <= reach;) {
        const { x, y, z } = cell;
        const block = blockAt(x, y, z);
        if (!block) return null;
        if (!SEEN_THROUGH.has(block.name)) {
            const shapes = !Array.isArray(block.shapes) ? CUBE : block.shapes.length ? block.shapes : PLANT;
            const met = shapes.map(([a, b, c, d, e, f]) => meets(eye, along, [x + a, y + b, z + c, x + d, y + e, z + f])).filter(at => at !== null);
            if (met.length && Math.min(...met) <= reach) return { block, x, y, z, distance: Math.min(...met) };
        }
        const axis = axes.reduce((nearest, one) => (next[one] < next[nearest] ? one : nearest));
        entered = next[axis];
        next[axis] += apart[axis];
        cell[axis] += step[axis];
    }
    return null;
}

/** The nearest of `entities` the line meets, by the box each takes up. */
export function entityLookedAt({ eye, along }, entities, reach = GAZE_REACH) {
    let nearest = null;
    for (const entity of entities) {
        const { x, y, z } = entity.position, half = (entity.width ?? 0.6) / 2;
        const distance = meets(eye, along, [x - half, y, z - half, x + half, y + (entity.height ?? 1.8), z + half]);
        if (distance !== null && distance <= Math.min(reach, nearest?.distance ?? Infinity)) nearest = { entity, distance };
    }
    return nearest;
}
