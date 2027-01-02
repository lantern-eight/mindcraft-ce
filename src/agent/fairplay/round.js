// SPDX-License-Identifier: CC0-1.0
// What the bot saw as it turned round, in a line each: who is about, and how the land lies on each side.
//
// It takes in what is on screen at each look and nothing else. Who is about comes from the world queries, so with fair
// play on it is whom the bot perceives; the land is the skyline (skyline.js), one rough height to each piece.
import { isAlive } from '../library/alive.js';
import { byKind } from '../library/where.js';
import { getNearbyEntities } from '../library/world.js';
import { villagerOf } from '../../utils/mcdata.js';

const FAR = 128;         // blocks: how far off a mob is told of
const KINDS = 6;         // the most kinds of them
const PIECE = 16;        // blocks a side: a piece of the skyline
const SIDES = ['north', 'east', 'south', 'west'];
const FEW_PIECES = 3;    // fewer than this of a side in view, and something close by hides it
const MOSTLY = 0.6, SOME = 0.2;  // how much of a side is water or woods for it to be called that, or to have some
const LIES_HIGHER = 10;  // blocks over or under the bot for the land to be called higher or lower than where it stands

const sideOf = (dx, dz) => (Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'east' : 'west') : (dz > 0 ? 'south' : 'north'));
const middleOf = (list, of) => list.map(of).sort((a, b) => a - b)[Math.floor(list.length / 2)];

/**
 * @param {object} bot
 * @param {() => {tx: number, tz: number, y: number, wet: number, wooded?: number}[]} landInView - skyline.js `skyline`
 * @returns {{look: () => void, lines: () => string[]}} `look` takes in what is on screen now; `lines` is what was seen
 *   since this was made
 */
export function createRound(bot, landInView) {
    const about = new Map(), land = new Map();
    return {
        look() {
            for (const entity of getNearbyEntities(bot, FAR)) {
                if (entity === bot.entity || !isAlive(bot, entity)) continue;
                about.set(entity.id, { name: villagerOf(entity) ? 'villager' : entity.name, username: entity.username, position: entity.position.clone() });
            }
            for (const piece of landInView()) land.set(`${piece.tx},${piece.tz}`, piece);
        },
        lines() {
            const here = bot.entity?.position;
            return here ? [aboutInWords([...about.values()], here), landInWords([...land.values()], here)].filter(Boolean) : [];
        },
    };
}

/** "3 sheep (the nearest 24 blocks north-east), 1 zombie 30 blocks west, Sam 5 blocks east." */
function aboutInWords(about, here) {
    return about.length ? `About: ${byKind(about, here, KINDS)}.` : 'No animals, mobs or players in view.';
}

/**
 * How the land lies on each side, out of the pieces of the skyline that were seen: "north woods, 20 higher; east water".
 * @param {{tx: number, tz: number, y: number, wet: number, wooded?: number}[]} pieces
 * @param {{x: number, y: number, z: number}} here
 * @returns {string|null} null with hardly any land in view, as in a cave
 */
export function landInWords(pieces, here) {
    const sides = new Map(SIDES.map(side => [side, []]));
    for (const piece of pieces) {
        const dx = piece.tx * PIECE + PIECE / 2 - here.x, dz = piece.tz * PIECE + PIECE / 2 - here.z;
        sides.get(sideOf(dx, dz)).push({ ...piece, away: Math.hypot(dx, dz) });
    }
    if ([...sides.values()].every(side => side.length < FEW_PIECES)) return null;
    return `Land: ${[...sides].map(([side, seen]) => `${side} ${sideInWords(seen, here)}`).join('; ')}.`;
}

function sideInWords(seen, here) {
    if (seen.length < FEW_PIECES) return 'hidden by what stands close';
    const water = seen.filter(piece => piece.wet), dry = seen.filter(piece => !piece.wet);
    if (water.length >= seen.length * MOSTLY) return 'water';
    const woods = dry.filter(piece => piece.wooded).length / dry.length;
    const higher = Math.round(middleOf(dry, piece => piece.y) - here.y);
    return [
        woods >= MOSTLY ? 'woods' : woods >= SOME ? 'some trees' : 'open land',
        Math.abs(higher) < LIES_HIGHER ? '' : `${Math.abs(higher)} ${higher > 0 ? 'higher' : 'lower'}`,
        water.length >= seen.length * SOME ? `water ${Math.round(Math.min(...water.map(piece => piece.away)))} blocks off` : '',
    ].filter(Boolean).join(', ');
}
