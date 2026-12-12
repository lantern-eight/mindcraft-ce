// SPDX-License-Identifier: CC0-1.0
// Which way a placed stair faces, and where to stand to place it facing a given way.
//
// The game turns a stair to face the way the player looks as they click, to the nearest of the four compass
// points, and sets its half by the point clicked: the top of a block below makes a bottom half, the underside
// of one above a top half, and on a side the upper or lower half of the face. So a player who wants a stair
// facing north stands south of the spot and clicks a side they can see, looking north. The bot does the same:
// it looks at the point it clicks, as for any other block, and the stair faces the way that look goes. It
// never clicks a point it isn't looking at, which would turn the stair without the bot turning, and click a
// side it might not see.
import pf from 'mineflayer-pathfinder';

// A compass point's step on the ground: north is toward -z, as in the game.
const WAYS = { north: { x: 0, z: -1 }, south: { x: 0, z: 1 }, east: { x: 1, z: 0 }, west: { x: -1, z: 0 } };
export const STAIR_FACINGS = Object.keys(WAYS);

// mineflayer's player eye height, for a spot the bot isn't standing in yet.
const EYE_HEIGHT = 1.62;
// How far the eye may be from the point clicked: within every edition's survival reach to the block's box.
const CLICK_REACH = 4;

/**
 * The point on a block's face the bot clicks, from where the half comes: the middle of the face, or on a side
 * a quarter of a block up or down from it for a top or bottom half. The same point mineflayer's placing
 * looks at and clicks.
 * @param {{x:number,y:number,z:number}} blockPos - the block clicked
 * @param {{x:number,y:number,z:number}} face - the step out of it, through the face clicked
 * @param {'top'|'bottom'} [half]
 */
export function clickPoint(blockPos, face, half) {
    let dy = 0.5 + face.y * 0.5;
    if (face.y === 0 && half === 'top') dy += 0.25;
    if (face.y === 0 && half === 'bottom') dy -= 0.25;
    return { x: blockPos.x + 0.5 + face.x * 0.5, y: blockPos.y + dy, z: blockPos.z + 0.5 + face.z * 0.5 };
}

/**
 * The compass point a look from `eye` to `point` faces, as the game rounds it, or null when it is straight up
 * or down, or exactly between two.
 */
export function facingFrom(eye, point) {
    const dx = point.x - eye.x, dz = point.z - eye.z;
    if (Math.abs(Math.abs(dx) - Math.abs(dz)) < 1e-6) return null;
    if (Math.abs(dx) > Math.abs(dz)) return dx > 0 ? 'east' : 'west';
    return dz > 0 ? 'south' : 'north';
}

/** The bot's eye, where it stands now. */
export function eyeOf(bot) {
    const p = bot.entity.position;
    return { x: p.x, y: p.y + (bot.entity.eyeHeight ?? EYE_HEIGHT), z: p.z };
}

/**
 * Whether from `eye` the bot can click `point`, on a face looking out along `face`, and have the stair face
 * `facing`: the look faces that way, the face is turned toward the eye, and the point is within reach.
 */
export function clicksFacing(eye, point, face, facing) {
    const toEye = { x: eye.x - point.x, y: eye.y - point.y, z: eye.z - point.z };
    return facingFrom(eye, point) === facing
        && toEye.x * face.x + toEye.y * face.y + toEye.z * face.z > 0
        && Math.hypot(toEye.x, toEye.y, toEye.z) <= CLICK_REACH;
}

/**
 * A place to stand from which one of `sides` can be clicked with the stair facing `facing`: two blocks back
 * from the stair's spot, the other way from its facing, or near there. The bot's body must stay out of the
 * spot itself.
 */
export class GoalStairFacing extends pf.goals.GoalNear {
    /**
     * @param {{x:number,y:number,z:number}} target - the cell the stair goes in
     * @param {string} facing - north, south, east or west
     * @param {{point:object, face:object}[]} sides - each point the bot could click, and its face's step out
     */
    constructor(target, facing, sides) {
        const way = WAYS[facing];
        super(target.x - 2 * way.x, target.y, target.z - 2 * way.z, 1);
        this.target = target;
        this.facing = facing;
        this.sides = sides;
    }

    isEnd(node) {
        if (node.x === this.target.x && node.z === this.target.z && node.y >= this.target.y - 1 && node.y <= this.target.y) return false;
        const eye = { x: node.x + 0.5, y: node.y + EYE_HEIGHT, z: node.z + 0.5 };
        return this.sides.some(({ point, face }) => clicksFacing(eye, point, face, this.facing));
    }
}
