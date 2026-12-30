// SPDX-License-Identifier: CC0-1.0
// Whether a bot is held in on every side, and which of the blocks that hold it were put there by someone else.
//
// Good-neighbor rules keep what others placed standing, and a bot can end up behind it: a teammate caps the hole it
// is digging in, or closes the wall of the hut it is in. A player opens one block, and says so. This tells that spot
// from every other one with no route: a bot that can walk about and only can't get to where it was sent (the inside
// of someone's locked house, say) is not held in, and nothing is opened for it.

/** The most cells a bot can stand in that still hold it: a hut's floor and some more. With room for more it is out in the world, or in a cave. */
export const POCKET_CELLS = 80;
const DROP = 3;     // how far down a step goes
const THICK = 2;    // blocks: how thick a wall may be and still count as what holds the bot

const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DOOR = /(door|gate)$/;
// What is never opened to get out: what holds someone's things, or is a bed.
const NOT_TO_OPEN = /chest$|barrel$|shulker_box$|furnace$|smoker$|hopper$|dropper$|dispenser$|_bed$|^bed$|spawner$/;

/**
 * The cells a bot can stand in without digging or building, from where it stands, or null when they are too many for
 * the bot to be held in.
 * @param {{x: number, y: number, z: number}} feet - the cell of its feet
 * @param {(x: number, y: number, z: number) => boolean} open - whether a body passes a cell. One it doesn't know is open
 * @param {number} [most]
 * @returns {{x: number, y: number, z: number}[]|null}
 */
export function pocketOf(feet, open, most = POCKET_CELLS) {
    const cells = [feet], seen = new Set([`${feet.x},${feet.y},${feet.z}`]);
    for (const { x, y, z } of cells) {
        for (const [dx, dz] of SIDES) {
            const [nx, nz] = [x + dx, z + dz];
            let ny = null;
            if (open(nx, y, nz) && open(nx, y + 1, nz)) {
                ny = y;
                // Down to what it would stand on. A drop too deep to step down is a way out all the same: it falls.
                while (y - ny <= DROP && open(nx, ny - 1, nz)) ny--;
                if (y - ny > DROP) return null;
            } else if (open(nx, y + 1, nz) && open(nx, y + 2, nz) && open(x, y + 2, z)) ny = y + 1;
            if (ny === null || seen.has(`${nx},${ny},${nz}`)) continue;
            if (cells.length === most) return null;
            seen.add(`${nx},${ny},${nz}`);
            cells.push({ x: nx, y: ny, z: nz });
        }
    }
    return cells;
}

/**
 * The blocks someone else placed that hold the bot in, by cell, or null when nothing does, or nothing that may be opened,
 * or when any of it stands at a player's asking and only bots' blocks may be opened.
 * @param {object} options
 * @param {{x: number, y: number, z: number}} options.feet
 * @param {(x: number, y: number, z: number) => {name: string, boundingBox: string}|null} options.blockAt - what the bot knows there
 * @param {(block: object) => ({why: string, owner?: string|null}|null)} options.refusal - why the bot may not break it (neighbor/points.js PROTECTOR)
 * @param {(name: string) => boolean} options.isBot - whether a block built for this one is a bot's, and not a player's
 * @param {boolean} [options.anyones] - whether anyone's may be opened (the `break_out` rule), or only what is known for a bot's
 * @returns {Map<string, string>|null} the block's name at each cell, `x,y,z`
 */
export function heldInBy({ feet, blockAt, refusal, isBot, anyones = true }) {
    const open = (x, y, z) => { const block = blockAt(x, y, z); return !block || block.boundingBox !== 'block' || DOOR.test(block.name); };
    const cells = pocketOf(feet, open);
    if (!cells) return null;
    const holding = new Map(), looked = new Set();
    for (const { x, y, z } of cells) {
        for (let dx = -THICK; dx <= THICK; dx++) for (let dz = -THICK; dz <= THICK; dz++) for (let dy = 0; dy <= 1 + THICK; dy++) {
            const [bx, by, bz] = [x + dx, y + dy, z + dz], key = `${bx},${by},${bz}`;
            if (looked.has(key)) continue;
            looked.add(key);
            const block = blockAt(bx, by, bz);
            if (block?.boundingBox !== 'block' || NOT_TO_OPEN.test(block.name)) continue;
            const reason = refusal(block);
            if (!reason || reason.why === 'area') continue;
            // A player had the bot built in here, or this shut: theirs to say, and the wall beside it is no way round that.
            if (!anyones && reason.owner && !isBot(reason.owner)) return null;
            if (!anyones && !reason.owner) continue;
            holding.set(key, block.name);
        }
    }
    return holding.size ? holding : null;
}
