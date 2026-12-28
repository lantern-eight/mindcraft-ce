// SPDX-License-Identifier: CC0-1.0
// Which bed the bot lies down in, of the ones it knows: its own, then the nearest that is nobody's it knows of, and
// one in a village last, since that is most likely a villager's. Plain code, no game.

const FROM_VILLAGER = 16; // blocks along the ground from a villager to its bed, at most
const FROM_BELL = 32;     // and from the bell its village meets at

const same = (a, b) => a.x === b.x && a.y === b.y && a.z === b.z;
const along = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * @param {{x: number, y: number, z: number}[][]} beds - each bed as its two cells, nearest first
 * @param {object} known
 * @param {{x: number, y: number, z: number}|null} known.home - the bed the bot comes back at when it dies
 * @param {(cell: object) => boolean} known.own - whether the bot set this block up itself, and for itself
 * @param {object[]} known.villagers - where villagers are, or were when last seen
 * @param {object[]} known.bells
 * @returns {number[]} the places in `beds`, the bed to try first at the front
 */
export function bedOrder(beds, { home = null, own = () => false, villagers = [], bells = [] }) {
    const rank = cells => {
        if (home && cells.some(cell => same(cell, home))) return 0;
        if (cells.some(own)) return 1;
        const village = villagers.some(at => along(at, cells[0]) <= FROM_VILLAGER) || bells.some(at => along(at, cells[0]) <= FROM_BELL);
        return village ? 3 : 2;
    };
    return beds.map((cells, i) => ({ i, rank: rank(cells) })).sort((a, b) => a.rank - b.rank || a.i - b.i).map(({ i }) => i);
}
