// SPDX-License-Identifier: CC0-1.0
// The step up into a shut door.
//
// Many a house has its floor a block above the ground, with the door on it, so whoever comes in jumps up into the doorway.
// The library opens a shut door only on the step straight into it, so to a bot such a house had no way in: it walked round it and
// gave up. Here that step is one more a route may take: from below the bot clicks the door open, then jumps in.
import Move from 'mineflayer-pathfinder/lib/move.js';

const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const JUMP_COST = 2;    // as the library prices a jump up
const HIGHEST = 1.2;    // blocks: what a jump gets the bot onto
const DOORS = /_door$|_fence_gate$|^fence_gate$/; // a trapdoor is climbed through, not walked through

/** Whether a door stands open: Java keeps it as `open`, Bedrock as `open_bit`. */
function isOpen(block) {
    const { open, open_bit: bit } = block.getProperties?.() ?? {};
    return open === true || open === 'true' || Number(bit) === 1;
}

/**
 * The steps from a cell up into a doorway whose door is shut.
 * @param {object} movements - the pathfinder's `Movements` the search runs with
 * @param {{x: number, y: number, z: number, remainingBlocks: number}} node - the cell of the bot's feet
 * @returns {object[]} the library's kind of moves, each with the click that opens the door
 */
export function stepsUpToDoors(movements, node) {
    if (!movements.canOpenDoors) return [];
    const steps = [];
    for (const [dx, dz] of AROUND) {
        const door = movements.getBlock(node, dx, 1, dz);
        if (!door.openable || !DOORS.test(door.name) || isOpen(door)) continue;
        const sill = movements.getBlock(node, dx, 0, dz), over = movements.getBlock(node, dx, 2, dz);
        if (!sill.physical || sill.height - movements.getBlock(node, 0, -1, 0).height > HIGHEST) continue;
        if (!movements.getBlock(node, 0, 2, 0).safe) continue; // no room to jump
        if (!over.safe && !(over.type === door.type && door.name.endsWith('_door'))) continue; // a door's upper half opens with its lower
        const { x, y, z } = door.position;
        steps.push(new Move(x, y, z, node.remainingBlocks, JUMP_COST, [], [{ x, y, z, dx: 0, dy: 0, dz: 0, useOne: true }]));
    }
    return steps;
}
