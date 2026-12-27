// SPDX-License-Identifier: CC0-1.0
// Ways up or down that the bot has seen: a hole with a step in it, a stair, a ledge. What a person who looks for a way to
// someone below heads for, though they can't see yet where it goes. By what the bot knows of the ground, and no more.

const REACH = 12;       // blocks across from the bot
const DEEP = 8;         // blocks up or down
const PLAYER_ABOUT = 24; // blocks across from the player: farther off it is some other place
const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const BAD = /water|lava|fire|cactus|magma|sweet_berry|powder_snow|cobweb/;

/**
 * The spots a body can stand in that are nearer the player's height than the bot is, each with another beside it a step
 * up or down at the most, so that a pit it could not step out of is none.
 * @param {(cell: {x: number, y: number, z: number}) => object|null} at - the block the bot knows of there
 * @param {{x: number, y: number, z: number}} here - the bot's feet
 * @param {{x: number, y: number, z: number}} to - the player
 * @returns {{x: number, y: number, z: number}[]} the nearest to the player's height first, then the nearest to the bot
 */
export function openings(at, here, to) {
    const feet = { x: Math.floor(here.x), y: Math.floor(here.y + 0.01), z: Math.floor(here.z) }, way = Math.sign(Math.round(to.y) - feet.y);
    const known = new Map();
    const block = (x, y, z) => { const key = `${x},${y},${z}`; if (!known.has(key)) known.set(key, at({ x, y, z })); return known.get(key); };
    const open = (x, y, z) => { const b = block(x, y, z); return Boolean(b) && b.boundingBox === 'empty' && !BAD.test(b.name); };
    const stands = (x, y, z) => open(x, y, z) && open(x, y + 1, z) && block(x, y - 1, z)?.boundingBox === 'block' && !BAD.test(block(x, y - 1, z).name);
    const found = [];
    for (let up = 1; up <= Math.min(DEEP, Math.abs(Math.round(to.y) - feet.y)); up++) {
        const y = feet.y + way * up;
        for (let x = feet.x - REACH; x <= feet.x + REACH; x++) for (let z = feet.z - REACH; z <= feet.z + REACH; z++) {
            if (Math.hypot(x - to.x, z - to.z) > PLAYER_ABOUT || !stands(x, y, z)) continue;
            if (SIDES.some(([dx, dz]) => [-1, 0, 1].some(dy => stands(x + dx, y + dy, z + dz)))) found.push({ x, y, z });
        }
    }
    const far = cell => Math.hypot(cell.x - here.x, cell.y - here.y, cell.z - here.z);
    return found.sort((a, b) => Math.abs(a.y - to.y) - Math.abs(b.y - to.y) || far(a) - far(b));
}
