// SPDX-License-Identifier: CC0-1.0
// In what order a plan's blocks go in. As a player builds: what stands by itself first, a layer at a time from the
// ground, and the far side of each layer before the near one, so that nobody walls themselves off from it
// (library/fill_order.js). What hangs on a wall or stands on a floor (torches, doors, carpets) goes in after the
// rest of its layer: the floor and the wall that hold it are there, and with no roof on yet it is in reach.
// A bed goes in before the walls round it: it is placed from its foot's end, looking along it, and with a wall there nobody
// can stand so. Pure.

const FIRST = /(^|_)bed$/;
const HANGS = /torch$|lantern$|ladder$|door$|carpet$|button$|^lever$|_sign$|_banner$|rail$|_pressure_plate$|chain$|^bell$|^vine$|^flower_pot$|^end_rod$|^repeater$|^comparator$/;

/** Whether a block is one that others hold up. */
export const hangs = (name, isFlimsy = () => false) => HANGS.test(name) || isFlimsy(name);

/**
 * The blocks to place, a layer at a time from the bottom: in each, beds first, and what stands by itself before what hangs on it.
 * @param {{x: number, y: number, z: number, name: string}[]} cells
 * @param {(name: string) => boolean} [isFlimsy] - whether the game's data has a block as one with no body
 * @returns {object[][]}
 */
export function layers(cells, isFlimsy) {
    const groups = new Map();
    for (const cell of cells) {
        const at = cell.y + (FIRST.test(cell.name) ? -0.25 : hangs(cell.name, isFlimsy) ? 0.5 : 0);
        if (!groups.has(at)) groups.set(at, []);
        groups.get(at).push(cell);
    }
    return [...groups].sort(([a], [b]) => a - b).map(([, layer]) => layer);
}

const away = (cell, here) => (cell.x + 0.5 - here.x) ** 2 + (cell.z + 0.5 - here.z) ** 2;
/**
 * A layer to place: from the cell farthest from the bot on, each time the one nearest to the last, as a player goes along a
 * wall. By distance from the bot alone it ran from corner to corner.
 */
export function alongFromFar(cells, here) {
    const left = [...cells].sort((a, b) => away(b, here) - away(a, here)), order = left.splice(0, 1);
    while (left.length) {
        const last = order.at(-1), steps = left.map(({ x, y, z }) => (x - last.x) ** 2 + (y - last.y) ** 2 + (z - last.z) ** 2);
        order.push(...left.splice(steps.indexOf(Math.min(...steps)), 1));
    }
    return order;
}
/** What was climbed on, from up there: the farthest from where the bot goes down again first, or it would cut its own way to those. */
export const farFirst = (cells, from) => [...cells].sort((a, b) => away(b, from) - away(a, from) || b.y - a.y);
/** Cells to clear, from the top down and the nearest first: those hide the ones behind them. */
export const topFirst = (cells, here) => [...cells].sort((a, b) => b.y - a.y || away(a, here) - away(b, here));
