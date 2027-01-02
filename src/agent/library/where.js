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

/**
 * Things by what they are, as `[kind, things]`: the kind with the nearest first, and the nearest of each first. Somebody with a
 * name of their own is a kind by themselves.
 * @param {{name: string, username?: string, position: {x: number, y: number, z: number}}[]} things
 * @param {{x: number, y: number, z: number}} here
 * @param {number} most - how many kinds
 */
export function nearestKinds(things, here, most) {
    const awayOf = ({ position }) => Math.hypot(position.x - here.x, position.y - here.y, position.z - here.z);
    return [...Map.groupBy([...things].sort((a, b) => awayOf(a) - awayOf(b)), thing => thing.username ?? thing.name)].slice(0, most);
}

/** Those in words: "3 sheep (the nearest 24 blocks north-east), 1 zombie 30 blocks west". */
export const kindsInWords = (kinds, here) => kinds.map(([kind, [nearest, ...others]]) => {
    const where = whereFrom(here, nearest.position);
    if (nearest.username) return `${kind} ${where}`;
    return others.length ? `${others.length + 1} ${kind} (the nearest ${where})` : `1 ${kind} ${where}`;
}).join(', ');

/** What there is of each kind and where its nearest is, in words, of no more than `most` kinds. */
export const byKind = (things, here, most) => kindsInWords(nearestKinds(things, here, most), here);
