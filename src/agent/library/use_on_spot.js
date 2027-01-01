// SPDX-License-Identifier: CC0-1.0
// Where to stand to use a tool on a block: a bucket on a pool of lava or water, a hoe on the ground, flint and
// steel on a block.
//
// `useToolOnBlock` (skills.js) asks here where to stand. A player looks for a spot the block can be reached from
// and seen from, and goes there: round a wall in front of a pool, through the doorway if that is the way, and to
// the edge of a pool rather than into it.
//
// So this picks no spot ahead of time. It hands the pathfinder a goal that is met by any cell to stand in
// where:
//   - the block's middle is within a survival player's reach of the eye (the edition seam's `survivalReach`);
//   - the line from the eye to a point on the block (its middle, or a liquid's surface, which a bucket's ray
//     meets) crosses no solid block the bot knows of, with a little room either side;
//   - the bot doesn't stand in lava or water itself, and, for a liquid, its eye is above the liquid's surface;
// and the walk (skills.js's `goToGoal`, so the route goes round lava as every walk's does) finds the nearest.
//
// Only when no such place can be reached and a block is still in the way does the bot dig it, and only a block
// the pathfinder would dig itself on a walk: never one beside lava or water, which would let the liquid out onto
// the bot.
//
// It reads blocks through world.js's provider: under fair play what the bot sees and remembers, a cell it has
// never seen taken as open; with fair play off, the world as it is.
import pf from 'mineflayer-pathfinder';
import Vec3 from 'vec3';
import { worldQueries } from './world_queries.js';
import { editionOf } from '../edition/index.js';
import { javaNameOf } from '../../utils/mcdata.js';

const EYE = 1.62;
const MARGIN = 0.3;     // blocks short of the full reach, for where in its cell the bot ends up
const OFF_MIDDLE = 0.3; // how far off the middle of its cell a walk may leave the bot (Bedrock leaves it where it stops)
const HALF_WIDTH = 0.3; // half the bot's width: how near a wall the middle of its body can come
const LIQUID = /^(lava|water)$/;
const RAY_MARGIN = 0.1;  // how thick the line of sight is taken to be, in blocks either side

const solid = block => Boolean(block) && block.boundingBox !== 'empty';

/**
 * Whether the line from `eye` to `to` crosses a solid block before it reaches the target cell. With a `margin`,
 * the line is that thick: a line that only grazes the corner of a block counts as crossing it, as the game's own
 * ray may meet the corner a thin line just misses.
 * @param {(pos: Vec3) => object|null} blockAt
 */
export function rayBlocked(blockAt, eye, to, target, { margin = 0 } = {}) {
    const d = Math.hypot(to.x - eye.x, to.y - eye.y, to.z - eye.z);
    const steps = Math.max(1, Math.ceil(d / 0.05));
    const offsets = margin > 0 ? [-margin, margin] : [0];
    const checked = new Set();
    const inTarget = (x, y, z) => x === target.x && y === target.y && z === target.z;
    for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const px = eye.x + (to.x - eye.x) * t, py = eye.y + (to.y - eye.y) * t, pz = eye.z + (to.z - eye.z) * t;
        if (inTarget(Math.floor(px), Math.floor(py), Math.floor(pz))) return false;
        for (const ox of offsets) for (const oy of offsets) for (const oz of offsets) {
            const x = Math.floor(px + ox), y = Math.floor(py + oy), z = Math.floor(pz + oz);
            const key = `${x},${y},${z}`;
            if (checked.has(key) || inTarget(x, y, z)) continue;
            checked.add(key);
            if (solid(blockAt(new Vec3(x, y, z)))) return true;
        }
    }
    return false;
}

/**
 * The points on the block to aim at: the middle of a solid block, and its top face; the surface of a liquid,
 * which is what a bucket's ray meets, at its middle and toward each corner.
 */
export function aimPoints(target, liquid) {
    const { x, y, z } = target;
    if (!liquid) return [{ x: x + 0.5, y: y + 0.5, z: z + 0.5 }, { x: x + 0.5, y: y + 0.95, z: z + 0.5 }];
    const points = [{ x: x + 0.5, y: y + 0.85, z: z + 0.5 }];
    for (const dx of [0.25, 0.75]) for (const dz of [0.25, 0.75]) points.push({ x: x + dx, y: y + 0.85, z: z + dz });
    return points;
}

/** The aim points whose line from `eye` is clear, with room to spare. */
export function clearAims(blockAt, eye, target, liquid) {
    return aimPoints(target, liquid).filter(point => !rayBlocked(blockAt, eye, point, target, { margin: RAY_MARGIN }));
}

/** The first aim point whose line from `eye` is clear, with room to spare, or null. */
export function clearAim(blockAt, eye, target, liquid) {
    return clearAims(blockAt, eye, target, liquid)[0] ?? null;
}

/**
 * The pathfinder goal: a cell to stand in from which the block can be reached and seen. A walk can end anywhere
 * in that cell, so with `anywhereInCell` the block must be in clear view from wherever in it the bot stands: the
 * middle, and each way off it as far as a walk leaves the bot. Without it, from the middle alone.
 * @param {(pos: Vec3) => object|null} blockAt
 * @param {{x:number,y:number,z:number}} target - the block's cell
 * @param {object} options - {reach, liquid, anywhereInCell}
 */
export function standToUseGoal(blockAt, target, { reach, liquid, anywhereInCell = false }) {
    const middle = { x: target.x + 0.5, y: target.y + 0.5, z: target.z + 0.5 };
    const known = new Map();
    const goal = new pf.goals.Goal();
    const eyeOf = node => ({ x: node.x + 0.5, y: node.y + EYE, z: node.z + 0.5 });
    // Each way off the middle, as far as the bot can be: a wall on that side keeps its body half its width away.
    const ways = anywhereInCell ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : [];
    const offFrom = (node, dx, dz) => ([0, 1].some(up => solid(blockAt(new Vec3(node.x + dx, node.y + up, node.z + dz))))
        ? 0.5 - HALF_WIDTH : OFF_MIDDLE);
    const seenFrom = node => [[0, 0], ...ways].every(([dx, dz]) => {
        const eye = eyeOf(node), off = dx || dz ? offFrom(node, dx, dz) : 0;
        return clearAim(blockAt, { x: eye.x + dx * off, y: eye.y, z: eye.z + dz * off }, target, liquid) !== null;
    });
    const distance = node => { const e = eyeOf(node); return Math.hypot(e.x - middle.x, e.y - middle.y, e.z - middle.z); };
    goal.heuristic = node => Math.max(0, distance(node) - reach);
    goal.isEnd = node => {
        const key = `${node.x},${node.y},${node.z}`;
        if (known.has(key)) return known.get(key);
        let ok = distance(node) <= reach && !(node.x === target.x && node.z === target.z && node.y <= target.y + 1);
        if (ok) {
            const feet = blockAt(new Vec3(node.x, node.y, node.z)), head = blockAt(new Vec3(node.x, node.y + 1, node.z));
            ok = ![feet, head].some(block => block && LIQUID.test(javaNameOf(block.name)));
        }
        if (ok && liquid) ok = eyeOf(node).y > target.y + 1;
        if (ok) ok = seenFrom(node);
        known.set(key, ok);
        return ok;
    };
    // Where it is going, for what reads a goal's spot (fair legs, looking ahead along the way).
    Object.assign(goal, { x: target.x, y: target.y, z: target.z });
    return goal;
}

/**
 * Whether something solid stands between the bot's eye and the point it aims at, as the bot looks now: the
 * game's own ray (the cursor) stops short of the point, on a block other than the target. Liquids don't stop
 * the cursor, so aiming at a pool it goes on to the floor under it, which is farther.
 */
function viewBlocked(bot, block, aim) {
    const hit = bot.blockAtCursor(5);
    if (!hit || hit.position.equals(block.position)) return false;
    const eye = bot.entity.position.offset(0, EYE, 0);
    const at = hit.intersect ?? hit.position.offset(0.5, 0.5, 0.5);
    return eye.distanceTo(at) < eye.distanceTo(aim) - 0.05;
}

/**
 * Moves the bot to a place it can use a tool on the block from, and looks at it. Returns whether its view is
 * clear.
 * @param {object} bot
 * @param {object} block - the block, as useToolOnBlock was given it
 * @param {object} options
 * @param {string} options.toolName
 * @param {number} [options.within] - how near the block the bot's eye has to be, for what takes less than its reach
 * @param {(bot: object, goal: object) => Promise<boolean>} options.goToGoal - skills.js's walk
 * @param {(bot: object, text: string) => void} options.log
 */
export async function standInViewOf(bot, block, { toolName, within = Infinity, goToGoal, log }) {
    const target = block.position;
    const middle = target.offset(0.5, 0.5, 0.5);
    const blockAt = pos => worldQueries(bot).believedAt(bot, pos);
    const reach = Math.min(within, editionOf(bot.registry).survivalReach().blocks - MARGIN);
    const liquid = LIQUID.test(javaNameOf(block.name));
    // A spot the block is in view from wherever in its cell the walk leaves the bot. Where there is none (a view
    // through a narrow gap, say), a spot it is in view from the middle of, as the walk may still stop near there.
    const eyeNow = () => bot.entity.position.offset(0, EYE, 0);
    for (const anywhereInCell of [true, false]) {
        try {
            await goToGoal(bot, standToUseGoal(blockAt, target, { reach, liquid, anywhereInCell }));
        } catch (error) {
            log(bot, `Could not get to a spot with a clear view of the ${block.name}: ${error.message}`);
        }
        if (bot.interrupt_code) return false;
        if (clearAims(blockAt, eyeNow(), target, liquid).length) break;
    }
    // Aim where the line is clear from where the bot ended up, and look there for the server too. The game's ray
    // is the judge: when it meets something on the way to one point, the next clear point is tried.
    const points = clearAims(blockAt, eyeNow(), target, liquid);
    let aim = middle;
    for (const point of points.length ? points : [middle]) {
        aim = new Vec3(point.x, point.y, point.z);
        await bot.lookAt(aim, true);
        if (!viewBlocked(bot, block, aim)) return true;
        if (bot.interrupt_code) return false;
    }
    // Nowhere to see it from: dig what stands in the way, if a walk would dig it too.
    const inWay = bot.blockAtCursor(5);
    const safe = bot.pathfinder?.movements?.safeToBreak?.(inWay) ?? false;
    if (!inWay || !safe || !bot.canDigBlock?.(inWay)) {
        log(bot, `Block ${inWay?.name ?? 'something'} is in the way, not using ${toolName}.`);
        return false;
    }
    log(bot, `Digging the ${inWay.name} in the way of the ${block.name}.`);
    await bot.dig(inWay);
    await bot.lookAt(aim, true);
    if (viewBlocked(bot, block, aim)) {
        log(bot, `Block ${bot.blockAtCursor(5)?.name ?? 'something'} is still in the way, not using ${toolName}.`);
        return false;
    }
    return true;
}
