// SPDX-License-Identifier: CC0-1.0
// What lies together: cells in groups, and the boxes round them, as `{ min: {x, y, z}, max: {x, y, z} }`, both ends in it.
const AXES = ['x', 'y', 'z'];

/** The middle of a block, which a distance to it is measured to. */
export const middleOf = ({ x, y, z }) => ({ x: x + 0.5, y: y + 0.5, z: z + 0.5 });

export const boxOf = ({ x, y, z }) => ({ min: { x, y, z }, max: { x, y, z } });

/** How far a cell lies from a box, in blocks on the axis where it is farthest: 0 in it. */
export const gapTo = ({ min, max }, cell) => Math.max(0, ...AXES.map(axis => Math.max(min[axis] - cell[axis], cell[axis] - max[axis])));

/** Makes a box reach round another as well, and answers it. */
export function growBox(box, other) {
    for (const axis of AXES) {
        box.min[axis] = Math.min(box.min[axis], other.min[axis]);
        box.max[axis] = Math.max(box.max[axis], other.max[axis]);
    }
    return box;
}

/**
 * Spots as groups of the ones that lie together, each linked to the next by at most `gap` blocks on each axis. The groups come in
 * the order of their first spots, and each begins with its first.
 */
export function together(spots, gap) {
    const side = n => Math.floor(n / gap);
    const boxes = new Map();   // a box `gap` wide -> the spots in it that are in no group yet
    const box = (x, y, z) => boxes.get(`${x},${y},${z}`);
    for (const spot of spots) {
        const key = `${side(spot.x)},${side(spot.y)},${side(spot.z)}`;
        if (!boxes.has(key)) boxes.set(key, new Set());
        boxes.get(key).add(spot);
    }
    const groups = [];
    for (const first of spots) {
        if (!box(side(first.x), side(first.y), side(first.z)).delete(first)) continue;
        const group = [first];
        // The group grows as it is gone over: each spot brings in the ones near it.
        for (const { x, y, z } of group) {
            for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
                const others = box(side(x) + dx, side(y) + dy, side(z) + dz);
                for (const other of others ?? []) {
                    if (Math.abs(other.x - x) > gap || Math.abs(other.y - y) > gap || Math.abs(other.z - z) > gap) continue;
                    others.delete(other);
                    group.push(other);
                }
            }
        }
        groups.push(group);
    }
    return groups;
}
