// SPDX-License-Identifier: CC0-1.0
// Looking before acting: how a skill reads a block it was given by its coordinates.
//
// A skill told "break the block at 3, 60, -2" used to read that block straight from the world data the
// bot is sent, which includes every block deep inside the ground. Whatever it then said or did gave the
// block away: "Skipping the block ... because it is lava", "diamond_ore in the way", the height of the
// surface above a sealed cave. A player handed those coordinates would have to go and look first.
//
// So those skills ask here instead. A block comes from world.js's provider: under fair play, what the bot
// perceives or remembers; otherwise the raw world, exactly as Mindcraft always had it. When the bot doesn't
// know a cell, or only remembers it, it walks close, looks at it and reads it again. If it still can't see
// the cell (it is buried), the skill is told so, and decides nothing from it.
//
// The walking is passed in (skills.js's goToGoal and goToPosition), so this module needs nothing from
// skills.js. The fair answers come from the bot's world queries, so it needs nothing from fair play either: with fair
// play off, every cell that is loaded is "in view", and nothing here walks or changes what a skill does.
import pf from 'mineflayer-pathfinder';
import Vec3 from 'vec3';
import { worldQueries } from './world_queries.js';
import { lookBeforeSearch } from './search_look.js';
import { assertActionOwner } from '../action_context.js';
import { isAir } from '../../utils/mcdata.js';

// How close to walk to a cell the bot can't see yet. Close enough to look into a hollow or round a corner,
// and well within reach even of a block below the feet, so the skill can act from there without moving
// again. Any closer and a cell just under the ground could only be reached by digging down to it, which
// is more than a look.
const NEAR = 3;

const cellOf = pos => new Vec3(Math.floor(pos.x), Math.floor(pos.y), Math.floor(pos.z));
const where = cell => `${cell.x}, ${cell.y}, ${cell.z}`;

/** The block at a cell as the bot knows it right now, without moving: null when it doesn't know. */
export function knownBlockAt(bot, pos) {
    return worldQueries(bot).blockAt(bot, cellOf(pos)) ?? null;
}

/**
 * True for a block the bot perceives right now. Perception hands out a remembered block as a stand-in
 * marked with when it was seen (`rememberedAt`); that is fine for planning, but what is there now may
 * have changed, and acting on a block needs it in view.
 */
export function inViewNow(block) {
    return Boolean(block) && block.rememberedAt === undefined;
}

/**
 * The block at a cell, for a skill about to decide something from it or act on it. In view: returned at
 * once. Unknown, or only remembered: the bot walks within three blocks, looks at it, and reads again.
 *
 * @param {object} bot
 * @param {{x:number,y:number,z:number}} pos
 * @param {(bot: object, goal: object) => Promise<unknown>} goToGoal - how the skill walks (skills.goToGoal)
 * @returns {Promise<{block: object|null, reason?: string}>} the block in view, or null and a sentence for
 *   the model saying why the skill can't go on
 */
export async function lookFirst(bot, pos, goToGoal) {
    const cell = cellOf(pos);
    let block = knownBlockAt(bot, cell);
    if (inViewNow(block)) return { block };
    try {
        await goToGoal(bot, new pf.goals.GoalNear(cell.x, cell.y, cell.z, NEAR));
    } catch (error) {
        // A stopped action ends here, as it would anywhere else. A walk that found no way only means the
        // bot looks from wherever it got to.
        assertActionOwner(bot);
        if (bot.interrupt_code) throw error;
    }
    await bot.lookAt?.(cell.offset(0.5, 0.5, 0.5)); // matters only with a narrowed field of view
    block = knownBlockAt(bot, cell);
    if (inViewNow(block)) return { block };
    return {
        block: null,
        reason: block
            ? `You can't see the block at ${where(cell)} from as close as you could get, so you can't tell what is there now.`
            : `You can't see the block at ${where(cell)}, even from close by: other blocks hide it. Uncover it first, or choose a block you can see.`,
    };
}

/**
 * Which block to place against, and which side of it to click, for a block to go at `target`. Only
 * neighbors the bot knows about are considered, so it never builds off a block it hasn't seen. Among
 * them, the first (in the caller's order of preference) whose clicked side is in view wins, since a
 * player can only click a side they can see; one that does something when clicked (a chest, a door)
 * comes after the rest of its group, since building off it takes a sneak. The sides the caller asked for
 * are one group and the others another: one of the asked-for sides in view is used, even one that acts when
 * clicked, before any other side. When no side is in view the first known one is returned anyway, and the
 * placement's own check says why it can't be done.
 *
 * @param {object} bot
 * @param {object} target - a Vec3, the cell the new block goes in
 * @param {object[]} dirs - Vec3 steps from the target to each neighbor, most preferred first
 * @param {(block: object) => boolean} isEmpty - true for a block that can't be built off (air, water...)
 * @param {(block: object) => boolean} [actsWhenClicked] - true for a block a click uses rather than builds off
 * @param {Set<object>} [asked] - the steps in `dirs` the caller asked for; all of them when left out
 * @returns {{buildOffBlock: object, faceVec: object}|null}
 */
export function sideToPlaceAgainst(bot, target, dirs, isEmpty, actsWhenClicked = () => false, asked = null) {
    let seenButActs = null, seenButActsAsked = false, fallback = null;
    for (const d of dirs) {
        const isAsked = !asked || asked.has(d);
        if (seenButActsAsked && !isAsked) break;
        const block = knownBlockAt(bot, target.plus(d));
        if (!block || isEmpty(block)) continue;
        const side = { buildOffBlock: block, faceVec: new Vec3(-d.x, -d.y, -d.z) };
        if (worldQueries(bot).seesFace(bot, block.position, side.faceVec)) {
            if (!actsWhenClicked(block)) return side;
            if (!seenButActs) { seenButActs = side; seenButActsAsked = isAsked; }
        }
        fallback ??= side;
    }
    return seenButActs ?? fallback;
}

// ---- Going up to the surface ----
//
// Mindcraft-CE's goToSurface (skills.js) finds the ground level in the columns around the bot from what it knows,
// and goes there, again and again until it is there. These are what it asks of this module (core hook 20): a look
// up before each round, as a player climbing out does; a wait to land before each judgment; a walk that climbs
// again when a pillar drops it back short; and, where the surface it finds is the cell the bot stands in, whether
// that cell is a pit to climb out of.

const LOOK_UP = 1.45; // radians: nearly straight up (the game stops a look at 90 degrees)
const SIDEWAYS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const solid = block => Boolean(block) && !isAir(block.name) && block.boundingBox === 'block';
/** Whether the bot has seen open air over a column's top: a player's height and one more, as no cave two high has. */
const seenOpen = (bot, spot) => [0, 1, 2].every(up => Boolean(knownBlockAt(bot, spot.offset(0, up, 0))));

/**
 * Under open sky, the bot may still stand at the bottom of a pit: the shaft it dug its way up, say, with
 * its head just level with the ground. A pit is the open ground at the bot's height, as far as it runs within
 * NEAR blocks, walled in all round at head height: one cell, or the few its climb dug, the staircase it came up
 * by among them (a climb out digs a staircase, as a route never digs straight up, and its top step is open on
 * the side it came in by). Then the way out is a step up onto ground with room over it beside any of those cells,
 * or else to rise until a wall is open: the feet height above the lowest wall. Returns the cell to go to, or null
 * when the bot isn't walled in: the open ground runs on further. A cell it hasn't seen is neither a wall, a step nor
 * a way on: it is left out. Each side was judged alone before, and a pit
 * two cells across, open at head height on two sides, was taken for the surface: the bot stood two blocks down
 * in a hilltop.
 */
function pitExit(bot) {
    const feet = cellOf(bot.entity.position);
    const at = (x, y, z) => knownBlockAt(bot, new Vec3(x, y, z));
    const isSolid = (x, y, z) => solid(at(x, y, z));
    const seen = new Set([`${feet.x},${feet.z}`]);
    const queue = [[feet.x, feet.z]];
    let exit = Infinity, step = null;
    while (queue.length) {
        const [x, z] = queue.shift();
        for (const [dx, dz] of SIDEWAYS) {
            const nx = x + dx, nz = z + dz;
            if (seen.has(`${nx},${nz}`)) continue;
            if (isSolid(nx, feet.y + 1, nz)) {
                let y = feet.y + 1;
                while (isSolid(nx, y, nz)) y++;
                exit = Math.min(exit, y);
                continue;
            }
            if (isSolid(nx, feet.y, nz)) {
                if (at(nx, feet.y + 1, nz) && !isSolid(nx, feet.y + 2, nz)) step ??= new Vec3(nx, feet.y + 1, nz);
                continue;
            }
            if (!at(nx, feet.y, nz) || !at(nx, feet.y + 1, nz)) continue; // never seen: neither a wall nor a way
            if (Math.max(Math.abs(nx - feet.x), Math.abs(nz - feet.z)) > NEAR) return null; // the open ground runs on
            seen.add(`${nx},${nz}`);
            queue.push([nx, nz]);
        }
    }
    return step ?? (exit === Infinity ? null : new Vec3(feet.x, exit, feet.z));
}

/**
 * A bot standing in a hole one block deep, walled in at its feet but not at its head, can step up and out.
 * So can one on the top step of a staircase it dug up out of the ground: walled in on three sides, with the
 * step it came up by open on the fourth, its head just over the ground; or with that ground a block over its feet
 * on two sides, and a hole the climb dug on a third; or with holes on every side that isn't rock. Returns the cell
 * to step up to, on ground the bot knows of with room to stand, or null when it isn't so walled in or knows of no
 * way out.
 */
function stepOut(bot) {
    const feet = cellOf(bot.entity.position);
    const sides = SIDEWAYS.map(([dx, dz]) => new Vec3(feet.x + dx, feet.y, feet.z + dz));
    const room = side => [1, 2].every(up => {
        const block = knownBlockAt(bot, side.offset(0, up, 0));
        return block && !solid(block) && block.boundingBox === 'empty';
    });
    const steps = sides.filter(side => solid(knownBlockAt(bot, side)) && room(side));
    if (steps.length === 0) return null;
    if (sides.filter(side => solid(knownBlockAt(bot, side))).length >= 3) return steps[0].offset(0, 1, 0);
    // A notch in a hilltop: ground a block over the bot's feet on two sides or more, and on the others no more than
    // one way on at its own level, open over a floor it knows (the step it came up by). A cell open over nothing
    // known to stand on is a hole its climb dug, no way on.
    const wayOn = side => {
        const at = knownBlockAt(bot, side);
        return Boolean(at) && !solid(at) && solid(knownBlockAt(bot, side.offset(0, -1, 0)));
    };
    const ways = sides.filter(wayOn).length;
    if (steps.length >= 2 && ways <= 1) return steps[0].offset(0, 1, 0);
    // With no way on at all, and every side seen, one step up is enough.
    if (ways === 0 && sides.every(side => knownBlockAt(bot, side))) return steps[0].offset(0, 1, 0);
    return null;
}

/**
 * Where to go to get out of the cell the bot stands in, when that cell is open ground at about the level
 * around it but is walled in: up its own column to the lowest wall's top, or a step up onto the ground beside.
 * Returns the cell to go to, or null when the bot isn't in a pit.
 */
export function pitWayOut(bot) {
    return pitExit(bot) ?? stepOut(bot);
}

/**
 * Where goToSurface heads, of the column tops it found round the bot (each the cell over the highest solid
 * block the bot knows of in its column), or null to judge by the ground level among them as it does. Under fair
 * play the bot knows little of the rock round it: a cave's roof, seen from below, is the top of its column as far
 * as the bot knows, and the ground level of a cave's roofs is no surface. A top is ground under open air when the
 * bot has seen the three cells over it open: a cave two high has two open cells over its floor, and until the bot
 * has seen the roof over them, its floor is the top of that column as far as the bot knows. With none of those
 * known, the surface is somewhere over what the bot knows, and the way on is up: to the highest top it knows of,
 * the nearest of those, to look again from there. With fair play off every cell is known, and this is always null.
 */
export function climbToward(bot, spots, pos) {
    if (spots.some(spot => seenOpen(bot, spot))) return null;
    const highest = Math.max(...spots.map(spot => spot.y));
    return spots.filter(spot => spot.y === highest).sort((a, b) => a.distanceTo(pos) - b.distanceTo(pos))[0];
}

/**
 * Looks round, where the bot has seen open air over itself: what is beside it says whether it is out or still down in
 * a pit, and coming up it has looked at nothing but the way up. Ways it has looked lately are left out, and a bot that
 * sees all around has nothing to turn for (the SEARCH_LOOK slot).
 */
export async function lookRoundOutside(bot) {
    if (seenOpen(bot, cellOf(bot.entity.position))) await lookBeforeSearch(bot, null);
}

/**
 * The cell the bot has climbed up to, when it is out: under open air the bot has seen, no lower than the ground level
 * found round it. Null when it isn't, or when the bot hasn't climbed. That level can be far too low under fair play:
 * the rock the bot came up through it has seen from inside its own stairs alone, and as far as it knows the ground
 * there is no higher than what it saw. Whether the cell is walled in is pitWayOut's to say.
 * @param {Vec3[]} spots - the column tops found round the bot
 * @param {Vec3} pos - the cell the bot stands in
 * @param {number} level - the ground level found among the spots
 * @param {number} from_y - the height the bot set out from
 */
export function climbedOut(bot, spots, pos, level, from_y) {
    if (pos.y <= from_y || pos.y < level) return null;
    return spots.find(spot => spot.distanceTo(pos) < 1 && seenOpen(bot, spot)) ?? null;
}

/**
 * Waits for the bot to be on its feet. The walk counts a cell reached as soon as the bot is in it, which on
 * a pillar can be the top of a jump; judged from there, the pit it is about to drop back into looks like
 * open ground. A swimmer has no ground to wait for. A bot with no physics (a test's) has no onGround, and is taken as
 * standing.
 */
export async function landed(bot, timeoutMs = 2000) {
    const started = Date.now();
    while (bot.entity?.onGround === false && !bot.entity.isInWater && Date.now() - started < timeoutMs) await new Promise(resolve => setTimeout(resolve, 50));
}

/**
 * Walks up to a height over the column, and stands there. A pillar's last block can fail to go down at the
 * top of a jump, and the bot drops back a block short; then it tries again, as a player would.
 */
export async function climbTo(bot, goToPosition, x, y, z) {
    for (let tries = 0; tries < 3; tries++) {
        const before = Math.floor(bot.entity.position.y);
        await goToPosition(bot, x, y, z, 0);
        await landed(bot);
        const now = Math.floor(bot.entity.position.y);
        if (now >= y || (tries > 0 && now <= before)) return;
    }
}

/**
 * Looks up the column. Through a player's screen the cells straight overhead are out of a level look. At a
 * player's turning speed (fairplay/turn_speed.js) the turn takes a moment, and a newer look, the walk's last
 * step say, ends it part way; so it is asked again until the bot faces up.
 */
export async function lookUp(bot) {
    for (let tries = 0; tries < 3 && bot.look; tries++) {
        await bot.look(bot.entity.yaw, LOOK_UP, true);
        if (!(Math.abs(bot.entity.pitch - LOOK_UP) > 0.05)) return;
    }
}
