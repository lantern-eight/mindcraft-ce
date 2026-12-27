// SPDX-License-Identifier: CC0-1.0
// Ways up or down that the bot has seen: a hole with a step in it, a stair, a ledge. What a person who looks for a way to
// someone below heads for, though they can't see yet where it goes. By what the bot knows of the ground, and no more.

const REACH = 12;       // blocks across from the bot
const DEEP = 8;         // blocks up or down
const PLAYER_ABOUT = 24; // blocks across from the player: farther off it is some other place
const EDGE_APART = 4;   // blocks from one edge looked over to the next
const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const BAD = /water|lava|fire|cactus|magma|sweet_berry|powder_snow|cobweb/;

/**
 * The spots nearer the player's height than the bot is that it can step to, a block up or down at a time: so a pit it could
 * not step out of is none, and neither is a ledge it only sees.
 *
 * After those come the edges of holes it can't see the bottom of, for one below: from some way off only the far wall of a
 * stairwell shows, and a person goes up to it and looks in.
 * @param {(cell: {x: number, y: number, z: number}) => object|null} at - the block the bot knows of there
 * @param {{x: number, y: number, z: number}} here - the bot's feet
 * @param {{x: number, y: number, z: number}} to - the player
 * @returns {{x: number, y: number, z: number, edge?: true}[]} spots to stand in: the nearest to the player's height first, then the
 *   nearest to the bot, and then the edges, the nearest to the bot first
 */
export function openings(at, here, to) {
    const feet = { x: Math.floor(here.x), y: Math.floor(here.y + 0.01), z: Math.floor(here.z) }, way = Math.sign(Math.round(to.y) - feet.y);
    const known = new Map();
    const block = (x, y, z) => { const key = `${x},${y},${z}`; if (!known.has(key)) known.set(key, at({ x, y, z })); return known.get(key); };
    const open = (x, y, z) => { const b = block(x, y, z); return Boolean(b) && b.boundingBox === 'empty' && !BAD.test(b.name); };
    const free = (x, y, z) => { const b = block(x, y, z); return !b || (b.boundingBox === 'empty' && !BAD.test(b.name)); };
    // Of the two cells a body takes up it may have seen one: with neither, it is a wall whose top was never seen.
    const stands = (x, y, z) => block(x, y - 1, z)?.boundingBox === 'block' && !BAD.test(block(x, y - 1, z).name) && free(x, y, z) && free(x, y + 1, z) && (open(x, y, z) || open(x, y + 1, z));
    // Open as far down as is known, with no ground seen under it.
    const bottomless = (x, y, z) => { let down = y; while (down > y - PLAYER_ABOUT && open(x, down, z)) down--; return down < y && !block(x, down, z); };
    // What it can step to from where it is, a block up or down at a time: a ledge it only sees is no way up to itself.
    // Level ground it has not looked at, what is right before its feet say, is taken to be there.
    const guessed = (x, y, z) => { const under = block(x, y - 1, z); return y === feet.y && free(x, y, z) && free(x, y + 1, z) && (!under || (under.boundingBox === 'block' && !BAD.test(under.name))); };
    const inReach = (x, z) => Math.abs(x - feet.x) <= REACH && Math.abs(z - feet.z) <= REACH;
    const starts = [[0, 0], ...SIDES].map(([dx, dz]) => ({ x: feet.x + dx, y: feet.y, z: feet.z + dz })).filter(cell => stands(cell.x, cell.y, cell.z));
    const keyOf = cell => `${cell.x},${cell.y},${cell.z}`, reached = new Map(starts.map(cell => [keyOf(cell), cell]));
    for (const cell of reached.values()) { // it grows as it goes
        for (const [dx, dz] of SIDES) for (const dy of [0, 1, -1]) {
            const next = { x: cell.x + dx, y: cell.y + dy, z: cell.z + dz };
            if (reached.has(keyOf(next)) || !inReach(next.x, next.z) || Math.abs(next.y - feet.y) > DEEP || !(stands(next.x, next.y, next.z) || guessed(next.x, next.y, next.z))) continue;
            // Room for the head on the way: over where it jumps from, or over where it steps down to.
            if (dy === 1 && !free(cell.x, cell.y + 2, cell.z)) continue;
            if (dy === -1 && !free(next.x, next.y + 2, next.z)) continue;
            reached.set(keyOf(next), next);
        }
    }
    const near = cell => Math.hypot(cell.x - to.x, cell.z - to.z) <= PLAYER_ABOUT;
    const found = [...reached.values()].filter(cell => near(cell) && Math.sign(cell.y - feet.y) === way && Math.abs(cell.y - feet.y) <= Math.abs(Math.round(to.y) - feet.y));
    const far = cell => Math.hypot(cell.x - here.x, cell.y - here.y, cell.z - here.z);
    const edges = [];
    if (way < 0) for (let x = feet.x - REACH; x <= feet.x + REACH; x++) for (let z = feet.z - REACH; z <= feet.z + REACH; z++) {
        if (Math.hypot(x - to.x, z - to.z) > PLAYER_ABOUT || !bottomless(x, feet.y - 1, z)) continue;
        for (const [dx, dz] of SIDES) if (reached.has(`${x + dx},${feet.y},${z + dz}`) && stands(x + dx, feet.y, z + dz)) edges.push({ x: x + dx, y: feet.y, z: z + dz, edge: true });
    }
    edges.sort((a, b) => far(a) - far(b));
    // One look over an edge does for what is near it.
    const apart = edges.filter((cell, i) => !edges.slice(0, i).some(other => Math.hypot(cell.x - other.x, cell.z - other.z) < EDGE_APART));
    return [...found.sort((a, b) => Math.abs(a.y - to.y) - Math.abs(b.y - to.y) || far(a) - far(b)), ...apart];
}
