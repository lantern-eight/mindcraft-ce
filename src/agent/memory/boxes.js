// SPDX-License-Identifier: CC0-1.0
// Boxes round cells that lie together, as `{ min: {x, y, z}, max: {x, y, z} }`, both ends in it.
const AXES = ['x', 'y', 'z'];

export const boxOf = ({ x, y, z }) => ({ min: { x, y, z }, max: { x, y, z } });

/** How far a cell lies from a box, in blocks on the axis where it is farthest: 0 in it. */
export const gapTo = ({ min, max }, cell) => Math.max(0, ...AXES.map(axis => Math.max(min[axis] - cell[axis], cell[axis] - max[axis])));

/** Makes a box reach round another as well. */
export function growBox(box, other) {
    for (const axis of AXES) {
        box.min[axis] = Math.min(box.min[axis], other.min[axis]);
        box.max[axis] = Math.max(box.max[axis], other.max[axis]);
    }
}
