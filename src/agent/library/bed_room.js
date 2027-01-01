// SPDX-License-Identifier: CC0-1.0
// Which ways there is room for a bed. It takes two cells in a row: the foot goes where the bed is placed, and the head in
// the cell beyond it, the way the player looks as they place it.

const WAYS = [['south', 0, 1], ['north', 0, -1], ['east', 1, 0], ['west', -1, 0]];
// What a block put in its cell takes the place of.
const GIVES_WAY = /^(air|cave_air|void_air|grass|short_grass|tall_grass|fern|dead_bush|snow)$/;
export const givesWay = name => GIVES_WAY.test(name);
const closed = block => block?.boundingBox === 'block';

export const isBedName = name => name === 'bed' || Boolean(name?.endsWith('_bed'));

/**
 * How a bed would lie with its foot in a cell, for each of the four ways.
 * @param {Vec3} foot
 * @param {(cell: Vec3) => object|null} blockAt - the block in a cell, null where the bot can't tell
 * @param {(block: object) => string} [nameOf] - a block's Java name
 * @returns {{facing: string, head: Vec3, inTheWay: string|null, seen: boolean, sleeps: boolean, stands: boolean, opens: boolean}[]}
 *   `inTheWay`: what keeps the head out of its cell, null for nothing the bot knows of; `seen`: whether it knows that cell;
 *   `sleeps`: no block right over either half, under which nobody can sleep; `stands`: there is a block under the head;
 *   `opens`: nothing known is in the way of who places it, at the foot's end
 */
export function waysToLie(foot, blockAt, nameOf = block => block.name) {
    return WAYS.map(([facing, dx, dz]) => {
        const head = foot.offset(dx, 0, dz), block = blockAt(head), behind = foot.offset(-dx, 0, -dz);
        return {
            facing, head, inTheWay: block && !givesWay(nameOf(block)) ? block.name : null, seen: Boolean(block),
            stands: closed(blockAt(head.offset(0, -1, 0))),
            sleeps: ![foot, head].some(half => closed(blockAt(half.offset(0, 1, 0)))),
            opens: ![behind, behind.offset(0, 1, 0)].some(cell => closed(blockAt(cell))),
        };
    });
}

/**
 * The ways with nothing in the way of the head, the best first: one the bot has seen, that can be slept in, with ground under
 * the head and room at the foot's end, where the bot stands to place it, and then the one it has the shortest way round for.
 * @param {ReturnType<waysToLie>} ways
 * @param {Vec3} foot
 * @param {Vec3} from - where the bot stands
 */
export function bestWays(ways, foot, from) {
    const ahead = ({ head }) => (head.x - foot.x) * (foot.x + 0.5 - from.x) + (head.z - foot.z) * (foot.z + 0.5 - from.z);
    return ways.filter(way => !way.inTheWay)
        .sort((a, b) => b.seen - a.seen || b.sleeps - a.sleeps || b.stands - a.stands || b.opens - a.opens || ahead(b) - ahead(a));
}
