// SPDX-License-Identifier: CC0-1.0
// Whom a blow would hurt besides the mob it is meant for.
//
// On Java Edition a sword's full blow from the ground sweeps: it hurts everyone standing close beside its target,
// friend or not (`sweepOf` at the edition seam has the game's own measures). A bot fighting beside the player it is
// with, or beside their dog, would hurt them with every swing, and a golem or a dog so hurt turns on the bot. How such
// a blow is struck instead is enforce.js's (`guardSweeps`).
//
// Plain code: it is handed the bot, the target and whoever is near, as the bot knows of them.

// Everyone is a little farther on by the time the server hears of the blow: about a tick of a run.
const MARGIN = 0.3;

const boxOf = (entity, side = 0, up = 0) => {
    const half = (entity.width ?? 0.6) / 2 + side, { x, y, z } = entity.position;
    return { minX: x - half, maxX: x + half, minY: y - up, maxY: y + (entity.height ?? 1.8) + up, minZ: z - half, maxZ: z + half };
};
const meet = (a, b) => a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY && a.minZ < b.maxZ && a.maxZ > b.minZ;

/**
 * Whether a blow at `target`, struck from the ground, would also hurt someone it must not.
 * @param {object} options
 * @param {{id: number, position: object}} options.me - the bot's own body
 * @param {object} options.target - what the blow is meant for. A projectile is batted away, never swept past
 * @param {{side: number, up: number, within: number}|null} options.sweep - how far the blow reaches round its target,
 *   from the edition seam, or null when it reaches nobody else
 * @param {() => object[]} options.others - the players and mobs the bot knows of near it
 * @param {(entity: object) => boolean} options.spare - whether a blow meant for another must not reach this one
 */
export function sweepsOver({ me, target, sweep, others, spare }) {
    if (!sweep || !me?.position || !target?.position || target.type === 'projectile') return false;
    const reached = boxOf(target, sweep.side + MARGIN, sweep.up + MARGIN);
    const near = ({ position: p }) => Math.hypot(p.x - me.position.x, p.y - me.position.y, p.z - me.position.z) < sweep.within + MARGIN;
    return others().some(other => other.id !== me.id && other.id !== target.id && other.position
        && near(other) && meet(reached, boxOf(other)) && spare(other));
}

/**
 * Whether the server may have the bot standing on the ground when it hears of a blow struck now. It moves a player by its
 * own reckoning too, ahead of what the client has told it: one who is about to land stands already, and their blow sweeps.
 * @param {{position: object, velocity?: object, onGround?: boolean, width?: number}} me - the bot's own body
 * @param {(x: number, y: number, z: number) => boolean} groundAt - whether that cell may be something to land on
 */
export function onGroundSoon({ position: p, velocity, onGround, width = 0.6 }, groundAt) {
    if (onGround) return true;
    const speed = velocity?.y ?? 0; // blocks a tick: how far the next tick takes it
    if (!(speed < 0)) return false;
    const lowest = p.y + speed + (speed - 0.08) * 0.98; // where the next two do
    const across = v => [...new Set([Math.floor(v - width / 2), Math.floor(v + width / 2)])];
    for (let y = Math.floor(p.y); y >= Math.floor(lowest); y--) {
        if (across(p.x).some(x => across(p.z).some(z => groundAt(x, y, z)))) return true;
    }
    return false;
}
