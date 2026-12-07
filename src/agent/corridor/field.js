// SPDX-License-Identifier: CC0-1.0
// The coarse plan of a long walk: from every tile round the trip, what the way to the goal costs.
//
// A plan made as one line of tiles says nothing of the tiles beside it, and a walk seldom keeps to a line: it
// goes round a tree, or finds the slope easier a little to the left. So the plan is worked out for every tile
// in a box round the trip at once, outward from the goal: each tile gets the cost of the cheapest way from it
// to the goal, over crossings priced in the direction they would be walked (tiles.js). From any tile the way
// on is then simply the neighbour that costs least to reach and go on from, and "as near the goal as that
// tile" is a region, every tile whose way left is no dearer, which a leg of the walk may end anywhere in.
//
// The box is the trip's own, widened by a margin, so a way round something wide can be planned; a goal
// hundreds of blocks off makes a few thousand tiles, worked out in a few milliseconds.
import { tileKey, neighborsOf } from './tiles.js';

const MARGIN = 32;          // tiles the box reaches beyond the trip on every side: 512 blocks
const MOST_TILES = 60_000;  // a bound on the box; a longer trip gets a narrower margin

/** A small binary heap of [cost, index] pairs, cheapest first. */
function createHeap() {
    const costs = [], items = [];
    const swap = (i, j) => { [costs[i], costs[j]] = [costs[j], costs[i]]; [items[i], items[j]] = [items[j], items[i]]; };
    return {
        get size() { return costs.length; },
        push(cost, item) {
            let i = costs.push(cost) - 1;
            items.push(item);
            while (i > 0) {
                const parent = (i - 1) >> 1;
                if (costs[parent] <= costs[i]) break;
                swap(i, parent);
                i = parent;
            }
        },
        pop() {
            const cost = costs[0], item = items[0], last = costs.length - 1;
            swap(0, last);
            costs.pop(); items.pop();
            for (let i = 0; ;) {
                const left = 2 * i + 1, right = left + 1;
                let least = i;
                if (left < last && costs[left] < costs[least]) least = left;
                if (right < last && costs[right] < costs[least]) least = right;
                if (least === i) break;
                swap(i, least);
                i = least;
            }
            return [cost, item];
        },
    };
}

/**
 * Works out the way to the goal from every tile round a trip.
 * @param {object} map - the tile map (tiles.js)
 * @param {{tx: number, tz: number}} from - the tile the bot is in
 * @param {{tx: number, tz: number}} goal - the tile the goal is in
 * @param {object} [options]
 * @param {Set<number>|null} [options.kept] - the crossings of the corridor chosen last time, a little cheaper
 * @param {number} [options.margin] - tiles the box reaches beyond the trip
 * @returns {{toGo: (tile) => number, next: (tile) => object|null, corridor: (tile, most?) => object[], crossings: (tiles) => Set<number>}}
 */
export function planField(map, from, goal, { kept = null, margin = MARGIN } = {}) {
    let reach = margin;
    const span = () => (Math.abs(goal.tx - from.tx) + 1 + 2 * reach) * (Math.abs(goal.tz - from.tz) + 1 + 2 * reach);
    while (reach > 4 && span() > MOST_TILES) reach = Math.floor(reach / 2);
    const minX = Math.min(from.tx, goal.tx) - reach, minZ = Math.min(from.tz, goal.tz) - reach;
    const width = Math.abs(goal.tx - from.tx) + 1 + 2 * reach, depth = Math.abs(goal.tz - from.tz) + 1 + 2 * reach;
    const inside = tile => tile.tx >= minX && tile.tx < minX + width && tile.tz >= minZ && tile.tz < minZ + depth;
    const indexOf = tile => (tile.tz - minZ) * width + (tile.tx - minX);
    const tileAt = index => ({ tx: minX + index % width, tz: minZ + Math.floor(index / width) });

    // Outward from the goal: a tile's cost is settled when it is the cheapest left, and each tile beside it is
    // then offered the way through it, at the price of the crossing INTO the settled tile.
    const costs = new Float64Array(width * depth).fill(Infinity);
    const settled = new Uint8Array(width * depth);
    const heap = createHeap();
    costs[indexOf(goal)] = 0;
    heap.push(0, indexOf(goal));
    while (heap.size) {
        const [cost, index] = heap.pop();
        if (settled[index]) continue;
        settled[index] = 1;
        const tile = tileAt(index);
        for (const beside of neighborsOf(tile.tx, tile.tz)) {
            if (!inside(beside)) continue;
            const at = indexOf(beside);
            if (settled[at]) continue;
            const through = cost + map.cost(beside, tile, kept);
            if (through < costs[at]) { costs[at] = through; heap.push(through, at); }
        }
    }

    const toGo = tile => (inside(tile) ? costs[indexOf(tile)] : Infinity);
    /** The tile to go into next from a tile: the one that costs least to cross into and go on from. */
    const next = tile => {
        let best = null, least = Infinity;
        for (const beside of neighborsOf(tile.tx, tile.tz)) {
            const cost = toGo(beside);
            if (cost === Infinity) continue;
            const through = cost + map.cost(tile, beside, kept);
            if (through < least) { least = through; best = beside; }
        }
        return best;
    };
    return {
        toGo,
        next,
        /** The tiles from a tile down to the goal, the tile itself first; at most `most` of them. */
        corridor(tile, most = Infinity) {
            const tiles = [tile], seen = new Set([tileKey(tile.tx, tile.tz)]);
            while (tiles.length < most) {
                const here = tiles[tiles.length - 1];
                if (here.tx === goal.tx && here.tz === goal.tz) break;
                const on = next(here);
                if (!on || seen.has(tileKey(on.tx, on.tz))) break;
                seen.add(tileKey(on.tx, on.tz));
                tiles.push(on);
            }
            return tiles;
        },
        /** The crossings along a line of tiles, to hand to the next plan as the corridor to keep to. */
        crossings(tiles) {
            const keys = new Set();
            for (let i = 1; i < tiles.length; i++) keys.add(map.crossingKey(tiles[i - 1], tiles[i]));
            return keys;
        },
    };
}
