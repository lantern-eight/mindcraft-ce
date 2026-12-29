// SPDX-License-Identifier: CC0-1.0
// How far a hit from the eye has to reach to touch something: the game measures it to the nearest point of the
// body, and for a few projectiles to the nearest point of a box a block bigger all round, the one a player aims at.

/** How far a survival player's hit reaches, in blocks from the eye. */
export const HIT_REACH = 3;

// The projectiles a player can hit, all drawn small and flying fast, so the game lets a player aim a block wide of them.
const AIMED_WIDE = new Set(['fireball', 'wind_charge', 'breeze_wind_charge', 'shulker_bullet']);

/**
 * The blocks between an eye and the nearest point where a hit lands on an entity, 0 when the eye is inside.
 * @param {{x: number, y: number, z: number}} eye
 * @param {{name?: string, width?: number, height?: number, position: object}} entity
 * @param {{x: number, y: number, z: number}} [at] - where it is by now, when that is known better than from the
 *   server's last word of it
 */
export function hitDistance(eye, entity, at = entity.position) {
    const wide = AIMED_WIDE.has(entity.name) ? 1 : 0;
    const half = (entity.width ?? 0.6) / 2 + wide;
    const low = at.y - wide, high = at.y + (entity.height ?? 1.8) + wide;
    return Math.hypot(Math.max(Math.abs(eye.x - at.x) - half, 0), Math.max(low - eye.y, 0, eye.y - high),
        Math.max(Math.abs(eye.z - at.z) - half, 0));
}
