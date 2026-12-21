// SPDX-License-Identifier: CC0-1.0
// The order a box is filled in by hand (fillBlocks): a layer at a time from the bottom, and in each layer the
// cells farthest from the bot first. A player filling a box by hand works toward themselves: a block set down
// near them first stands between them and the cells behind it, and hides the face each of those is placed
// against. Under fair play a block is placed only against a face the bot sees, so a box filled near side first
// got its near half and none of the rest.

/**
 * The cells of a box, in the order to fill them.
 * @param {{min_x: number, max_x: number, min_y: number, max_y: number, min_z: number, max_z: number}} box - whole numbers
 * @param {() => {x: number, z: number}} at - where the bot is; asked as each layer starts, since it moves as it fills
 * @returns {Generator<[number, number, number]>} x, y, z of each cell
 */
export function* fillOrder(box, at) {
    for (let y = box.min_y; y <= box.max_y; y++) {
        const here = at();
        const away = (x, z) => (x + 0.5 - here.x) ** 2 + (z + 0.5 - here.z) ** 2;
        const layer = [];
        for (let x = box.min_x; x <= box.max_x; x++) {
            for (let z = box.min_z; z <= box.max_z; z++) layer.push([x, z, away(x, z)]);
        }
        layer.sort((a, b) => b[2] - a[2]);
        for (const [x, z] of layer) yield [x, y, z];
    }
}
