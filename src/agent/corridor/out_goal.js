// SPDX-License-Identifier: CC0-1.0
// The goal of a bot down in a hollow or a hole: up and out of it, wherever that can be done.
//
// Where the bot came down from is one way out and often no way up: it slid down a face, or water carried it
// over a ledge. A player down there looks for any place where the open ground can be reached again, near or not.
// So this goal has arrived at the spot the bot came down from (`rim`), as a walk to it does, and as well in any
// cell about as high as that with nothing over it. What it asks of a route is height, so a search that can't
// finish ends as high as it got, not at the foot of the wall nearest the rim.
//
// Getting out takes ways an ordinary walk leaves alone. `climbsOut` says that this walk is one: fair legs let its
// routes swim up a waterfall (legs/fair_legs.js), and the travel guide leaves it to the pathfinder, which knows
// the way the bot came down as well as the trail does and looks for the others too.
import pf from 'mineflayer-pathfinder';

const WITHIN = 2;       // blocks from the rim that count as being there
const UP_PRICE = 40;    // what a search takes each block still to climb for: about what digging one step by hand costs

export class GoalOut extends pf.goals.GoalNear {
    /**
     * @param {{x: number, y: number, z: number}} rim - the spot the bot came down from
     * @param {number} below - blocks under the rim that a cell may lie and still be out
     * @param {(x: number, y: number, z: number) => boolean} roofed - whether a cell has a roof over it, as far as the bot knows
     */
    constructor(rim, below, roofed) {
        super(Math.floor(rim.x), Math.floor(rim.y), Math.floor(rim.z), WITHIN);
        this.floor = Math.floor(rim.y) - below;
        this.roofed = roofed;
        this.climbsOut = true;
    }

    heuristic(node) {
        return Math.max(0, this.floor - node.y) * UP_PRICE;
    }

    isEnd(node) {
        return super.isEnd(node) || (node.y >= this.floor && !this.roofed(node.x, node.y, node.z));
    }
}
