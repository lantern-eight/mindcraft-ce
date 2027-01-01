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
//
// What leads out may be out of sight from where the bot ended up: round a corner of the cave, a stream comes down.
// Digging a stair by hand takes minutes, so a player walks round first and looks up from here and there. GoalLookout
// is a walk to the next such spot. A spot well under the floor the climb began on is none: a drop is the cheapest step
// there is, so where a cave goes on down the walk would lead from ledge to ledge, away from the daylight. Both that
// walk and the climb before it are made with `onFoot` set: the stuck ladder (recovery/ladder.js) then digs no rock by
// hand for them.
import pf from 'mineflayer-pathfinder';

const WITHIN = 2;       // blocks from the rim that count as being there
// What a search takes each block still to climb for. More than a step up costs, so a search looks high first; and far
// less than a step dug up through rock, so that it goes down to the foot of a waterfall across the hollow rather than
// dig where the bot stands.
const UP_PRICE = 12;
const FLOOR_UNEVEN = 3; // blocks under where the climb began that a spot to look up from may lie: no floor is level

export class GoalOut extends pf.goals.GoalNear {
    /**
     * @param {{x: number, y: number, z: number}} rim - the spot the bot came down from
     * @param {number} below - blocks under the rim that a cell may lie and still be out
     * @param {(x: number, y: number, z: number) => boolean} roofed - whether a cell has a roof over it, as far as the bot knows
     * @param {object} [options]
     * @param {boolean} [options.onFoot] - whether the climb is to leave rock alone
     */
    constructor(rim, below, roofed, { onFoot = false } = {}) {
        super(Math.floor(rim.x), Math.floor(rim.y), Math.floor(rim.z), WITHIN);
        this.floor = Math.floor(rim.y) - below;
        this.roofed = roofed;
        this.climbsOut = true;
        this.onFoot = onFoot;
    }

    heuristic(node) {
        return Math.max(0, this.floor - node.y) * UP_PRICE;
    }

    isEnd(node) {
        return super.isEnd(node) || (node.y >= this.floor && !this.roofed(node.x, node.y, node.z));
    }
}

export class GoalLookout extends pf.goals.Goal {
    /**
     * @param {{x: number, y: number, z: number}[]} looked - the spots the bot has looked from
     * @param {number} apart - how far from each of them, across, the next one is
     * @param {number} [began] - how high the climb began; well under it is no place to look up from
     */
    constructor(looked, apart, began = -Infinity) {
        super();
        this.looked = looked;
        this.apart = apart;
        this.floor = Math.floor(began) - FLOOR_UNEVEN;
        this.climbsOut = true;
        this.onFoot = true;
    }

    // The nearest such spot will do, whichever way it lies.
    heuristic() { return 0; }

    isEnd(node) {
        return node.y >= this.floor && this.looked.every(spot => Math.hypot(node.x - spot.x, node.z - spot.z) >= this.apart);
    }
}
