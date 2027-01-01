// SPDX-License-Identifier: CC0-1.0
// Where one place is from another, in the words a player would use.

/**
 * "12 blocks north-east", the way a player would say it. 8-way compass, no coordinates. A point whose
 * height isn't known (a told place) is measured across the ground.
 */
export function whereFrom(here, to) {
    const dx = to.x - here.x, dz = to.z - here.z;
    const distance = Math.hypot(dx, to.y === null ? 0 : to.y - here.y, dz);
    if (distance < 1.5) return 'right here';
    const names = ['south', 'south-west', 'west', 'north-west', 'north', 'north-east', 'east', 'south-east'];
    const index = ((Math.round(Math.atan2(-dx, dz) / (Math.PI / 4)) % 8) + 8) % 8;
    const flat = Math.hypot(dx, dz);
    const direction = flat < 1.5 ? (to.y > here.y ? 'above' : 'below') : names[index];
    return `${Math.round(distance)} blocks ${direction}`;
}

const LEVEL = 4; // blocks up or down that still read as the same level

/** As `whereFrom`, and whether it lies above or below where that says something: "12 blocks north, below". */
export function whereWithHeight(here, to) {
    const where = whereFrom(here, to), up = to.y - here.y;
    return Math.abs(up) < LEVEL || / (above|below)$/.test(where) ? where : `${where}, ${up > 0 ? 'above' : 'below'}`;
}
