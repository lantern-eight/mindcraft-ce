// SPDX-License-Identifier: CC0-1.0
// The goal of one leg of a long walk: a region, not a point.
//
// A leg is steered at a tile a little way down the corridor, and it has arrived when the bot stands in any
// tile the leg accepts: that tile, or any other from which the way left to the goal is no dearer. A walk that
// finds the slope easier a tile to the left has done as well as one that kept to the line, and a walk sent to
// one spot on a mountain's face spends its time getting onto that spot.
//
// Standing in a tile means standing on its ground. The bottom of a pit, a cave under the tile or the foot of
// a ravine across it is in the tile on the map and is not where the plan counted on the walk being: a search
// that may end anywhere in a tile ends in the hole, since dropping in is the shortest way there. So a cell
// counts only when it is no more than PIT blocks under where the tile's ground stands, as far as the map
// knows it, and the search is steered at the ground of the tile aimed at, not at the columns it stands in.
// Nor is the search steered down into a hollow on the way: ground well under both where the leg began and the ground of
// the tile aimed at. A search that runs out of time walks to the cell it found nearest, and a cave mouth that goes in
// under the hill counts as nearer it with every step across: there is no way on from there, and the climb back out is
// by steps cut by hand. So each block down in a hollow counts for more than the block it is to climb.
// The map changes while a leg is walked, as the land far off comes into view, so what was asked of it is
// asked again when the walk says so (`fresh`).
import pf from 'mineflayer-pathfinder';
import { TILE, tileOf, tileKey } from './tiles.js';

const PIT = 8;  // blocks under a tile's ground that a cell may lie and still be on it
export const HOLLOW = 5;    // blocks under both where a leg began and the ground it is steered at where a hollow begins
const HOLLOW_PRICE = 2;     // and what each block farther down counts for on top of the climb

export class GoalRegion extends pf.goals.Goal {
    /**
     * @param {{tx: number, tz: number}} aim - the tile the search is steered at
     * @param {(tile: {tx: number, tz: number}) => boolean} accepts - whether standing in a tile is arriving
     * @param {(tile: {tx: number, tz: number}, guessed?: boolean) => number|null} [groundOf] - where a
     *   tile's ground stands, or null when the map doesn't know; with `guessed`, a guess will do
     *   (tiles.js `groundOf`)
     * @param {object} [options]
     * @param {number} [options.began] - how high the leg began; left out, no ground counts as a hollow
     */
    constructor(aim, accepts, groundOf = () => null, { began = -Infinity } = {}) {
        super();
        this.aim = aim;
        this.accepts = accepts;
        this.groundOf = groundOf;
        this.began = began;
        this.floors = new Map();  // tile key -> the lowest a cell in it may lie, or null, as last asked
        this.steered = undefined; // the floor the search is steered at: the aim's, guessed where not known
        this.hollow = -Infinity;  // the height under which a cell is down in a hollow
        // The middle of the tile aimed at: where the leg is headed, for whatever asks a goal where it is.
        this.x = aim.tx * TILE + TILE / 2;
        this.z = aim.tz * TILE + TILE / 2;
    }

    /** The map has changed: what was asked of it is asked again. */
    fresh() {
        this.floors.clear();
        this.steered = undefined;
    }

    /** How far a cell is from the tile aimed at, across, counted as the pathfinder counts a walk. */
    across(node) {
        const minX = this.aim.tx * TILE, minZ = this.aim.tz * TILE;
        const dx = Math.max(minX - node.x, 0, node.x - (minX + TILE - 1));
        const dz = Math.max(minZ - node.z, 0, node.z - (minZ + TILE - 1));
        return Math.abs(dx - dz) + Math.min(dx, dz) * Math.SQRT2;
    }

    /**
     * How far a cell is from the ground of the tile aimed at: across, and then up, for a cell that lies under
     * that ground. A search that can't finish walks to the cell it found nearest, so the foot of a gorge that
     * runs in under a high tile must not count as beside it: it is as far off as the climb out, and farther when it
     * is down in a hollow.
     */
    heuristic(node) {
        if (this.steered === undefined) {
            const ground = this.groundOf(this.aim, true);
            this.steered = ground === null ? null : ground - PIT;
            this.hollow = ground === null ? -Infinity : Math.min(ground, this.began) - HOLLOW;
        }
        return this.across(node) + (this.steered === null ? 0 : Math.max(0, this.steered - node.y))
            + Math.max(0, this.hollow - node.y) * HOLLOW_PRICE;
    }

    /** The lowest a cell in a tile may lie and still be on its ground; null when the map doesn't know. */
    floorOf(tile) {
        const key = tileKey(tile.tx, tile.tz);
        let floor = this.floors.get(key);
        if (floor === undefined) {
            const ground = this.groundOf(tile);
            this.floors.set(key, floor = ground === null ? null : ground - PIT);
        }
        return floor;
    }

    isEnd(node) {
        const tile = tileOf(node.x, node.z);
        if (!this.accepts(tile)) return false;
        const floor = this.floorOf(tile);
        return floor === null || node.y >= floor;
    }
}
