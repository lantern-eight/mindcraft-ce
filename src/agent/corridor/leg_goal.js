// SPDX-License-Identifier: CC0-1.0
// The goal of one leg of a long walk: a region, not a point.
//
// A leg is steered at a tile a little way down the corridor, and it has arrived when the bot stands in any
// tile the leg accepts: that tile, or any other from which the way left to the goal is no dearer. A walk that
// finds the slope easier a tile to the left has done as well as one that kept to the line, and a walk sent to
// one spot on a mountain's face spends its time getting onto that spot.
import pf from 'mineflayer-pathfinder';
import { TILE, tileOf } from './tiles.js';

export class GoalRegion extends pf.goals.Goal {
    /**
     * @param {{tx: number, tz: number}} aim - the tile the search is steered at
     * @param {(tile: {tx: number, tz: number}) => boolean} accepts - whether standing in a tile is arriving
     */
    constructor(aim, accepts) {
        super();
        this.aim = aim;
        this.accepts = accepts;
        // The middle of the tile aimed at: where the leg is headed, for whatever asks a goal where it is.
        this.x = aim.tx * TILE + TILE / 2;
        this.z = aim.tz * TILE + TILE / 2;
    }

    /** How far a cell is from the tile aimed at, across, counted as the pathfinder counts a walk. */
    heuristic(node) {
        const minX = this.aim.tx * TILE, minZ = this.aim.tz * TILE;
        const dx = Math.max(minX - node.x, 0, node.x - (minX + TILE - 1));
        const dz = Math.max(minZ - node.z, 0, node.z - (minZ + TILE - 1));
        return Math.abs(dx - dz) + Math.min(dx, dz) * Math.SQRT2;
    }

    isEnd(node) {
        return this.accepts(tileOf(node.x, node.z));
    }
}
