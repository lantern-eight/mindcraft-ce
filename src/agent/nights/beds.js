// SPDX-License-Identifier: CC0-1.0
// What the bot knows of beds, by what it has seen and remembers and by who it saw lie in them: whose each is, and which it
// would sleep in, near or a walk away. What is said of one and the order of them are worked out in own_bed.js.
import { RESPAWN_BED } from '../death_recovery/points.js';
import { isBedName } from '../library/bed_room.js';
import * as world from '../library/world.js';
import { WORLD_MEMORY } from '../memory/points.js';
import { PROTECTOR } from '../neighbor/points.js';
import { villagerOf } from '../../utils/mcdata.js';
import { bedsNear, carriedBed, halvesOf, isTaken } from './bed.js';
import { bedOrder, bedWords, standingOf } from './own_bed.js';

export const BED_NEAR = 32; // blocks: how far the bot looks for a bed
export const VIEW = 32;     // and sees a player in bed, or getting up
const VILLAGE = 64;         // how far round the bot it matters where villagers live
const NEAR_ONES = 3;        // of the beds that near, how many it may go to in turn
const IN_IT = 2;            // from somebody who lies down to the bed they lie in

/**
 * @param {object} ctx - the nights module's
 * @returns {object} the questions nights asks about beds
 */
export function createBeds(ctx) {
    const { bot } = ctx;
    const sleepers = new Map(); // a bed's cell -> who was seen lying in it
    const keyOf = ({ x, y, z }) => `${x},${y},${z}`;
    const cellsOf = ({ x, y, z, also = null }) => [{ x, y, z }, also].filter(Boolean);
    const blocksTo = p => bot.entity.position.distanceTo(p);

    /** Whether the bot set a block up itself, and for itself. */
    function isMine(cell) {
        const { own, owner } = ctx.ask(PROTECTOR)?.whose(cell) ?? {};
        return (Boolean(own) && !owner) || Boolean(ctx.ask(WORLD_MEMORY)?.isOwn?.(cell));
    }
    /** Whose a bed is, in a few words, when that is a player it can name: who it put it down for, or who it saw lie in it. */
    function playersOf(cell) {
        const owner = ctx.ask(PROTECTOR)?.whose(cell)?.owner, sleeper = sleepers.get(keyOf(cell));
        return owner ? `you put it down for ${owner}` : sleeper ? `${sleeper}'s, who slept in it` : null;
    }
    const putThere = ({ x, y, z }) => ctx.ask(WORLD_MEMORY)?.tagOf?.(x, y, z) === 'built';
    /** What tells whose the beds round a place are: where villagers are or were seen, and their bell. */
    const known = (round, within) => ({
        own: isMine, players: cell => Boolean(playersOf(cell)), putThere,
        villagers: [...world.getNearbyEntities(bot, VILLAGE).filter(entity => villagerOf(entity)).map(entity => entity.position),
            ...ctx.ask(WORLD_MEMORY)?.herdsNear?.(round, { kind: 'villager', maxDistance: within }) ?? []],
        bells: [...world.getNearestBlocks(bot, 'bell', VILLAGE, 8).map(block => block.position),
            ...ctx.ask(WORLD_MEMORY)?.nearestBlocks?.(['bell'], round, { maxDistance: within, limit: 8 }) ?? []],
    });
    const comesBackAt = () => ctx.ask(RESPAWN_BED)?.() ?? null;
    const isLast = cells => { const back = comesBackAt(); return Boolean(back) && cells.some(cell => keyOf(cell) === keyOf(back)); };

    /** Beds as blocks with the bot's own first and somebody's last. */
    function inOrder(beds) {
        if (beds.length < 2) return beds;
        return bedOrder(beds.map(halvesOf), { ...known(bot.entity.position, VILLAGE), home: comesBackAt() }).map(i => beds[i]);
    }

    /** A bed that stands, as own_bed.js has it, with how far it is. */
    const standing = cells => ({ kind: cells.some(isMine) ? 'own' : isLast(cells) ? 'last' : 'other', x: cells[0].x, y: cells[0].y, z: cells[0].z,
        cells, blocks: blocksTo(cells[0]) });
    /** Whose a bed is that isn't the bot's own, in a few words, as far as it knows; or null. */
    function whoseOf({ kind, cells }) {
        if (kind === 'own') return null;
        const how = standingOf(cells, known(cells[0], VILLAGE));
        if (how === 'players') return cells.map(playersOf).find(Boolean);
        return { village: "a villager's, most likely", 'put there': 'somebody else put it there' }[how] ?? null;
    }

    /**
     * The nearest bed that stands somewhere and is the bot's own, or the one it slept in last; or null. With a bed in the bag
     * that last one may be it, unless the bot has seen it stand there since.
     */
    function own() {
        const back = comesBackAt(), now = back && ctx.ask(WORLD_MEMORY)?.blockAt?.(back.x, back.y, back.z);
        const [set] = ctx.ask(WORLD_MEMORY)?.ownThings?.(bot.entity.position, { kinds: ['bed'], limit: 1 }) ?? [];
        return [set && standing(cellsOf(set)), back && (now ? isBedName(now) : !carriedBed(bot)) && standing([back])].filter(Boolean).sort((a, b) => a.blocks - b.blocks)[0] ?? null;
    }

    /** The beds near that it sees nobody in, its own first and somebody's last. */
    function freeNear() {
        const listed = new Set(), free = [];
        for (const block of inOrder(bedsNear(bot, BED_NEAR))) {
            const cells = halvesOf(block);
            if (free.length === NEAR_ONES || cells.some(cell => listed.has(keyOf(cell)))) continue;
            for (const cell of cells) listed.add(keyOf(cell));
            if (!isTaken(bot, cells)) free.push(standing(cells));
        }
        return free;
    }

    /**
     * The beds the bot can sleep in, the one to take first at the front: those near that it knows for nobody's, the one it
     * carries, its own a walk away, and somebody's last. Going to bed unasked it has one of its own before any other, since who set
     * that up may come to sleep in it, and never one it knows that a player sleeps in or put there.
     * @param {number} reach - how far it would walk to its own, in blocks
     * @param {{unasked?: boolean}} [how]
     */
    function choices(reach, { unasked = false } = {}) {
        const near = freeNear(), far = own();
        const isFar = far && far.blocks <= reach && !isTaken(bot, far.cells) && !near.some(bed => bed.cells.some(cell => keyOf(cell) === keyOf(far)));
        const isPlayers = bed => bed.cells.some(cell => playersOf(cell) || putThere(cell));
        const isLate = bed => bed.kind === 'other' && (unasked || Boolean(whoseOf(bed)));
        return [...near.filter(bed => !isLate(bed)), carriedBed(bot) && { kind: 'bag' }, isFar && far,
            ...near.filter(bed => isLate(bed) && !(unasked && isPlayers(bed)))].filter(Boolean);
    }

    const words = bed => bedWords(bed.kind === 'bag' ? bed : { ...bed, whose: whoseOf(bed) }, bot.entity.position);
    return {
        inOrder, own, choices, words, whoseOf,
        /** Of a bed as world memory has it: whether it is the bot's own, and what there is to say of whose it is. */
        isOwn: bed => cellsOf(bed).some(isMine),
        ownerOf: bed => (cellsOf(bed).some(isMine) ? 'your own' : whoseOf(standing(cellsOf(bed)))),
        /** Somebody was seen to lie down. */
        seenIn(entity) {
            const bed = bedsNear(bot, VIEW).find(block => block.position.distanceTo(entity.position) <= IN_IT);
            if (bed) for (const cell of halvesOf(bed)) sleepers.set(keyOf(cell), entity.username);
        },
        /** The bed the bot has for tonight, within `reach` blocks, in a sentence; or null. */
        tonight(reach) {
            const bed = carriedBed(bot) ? { kind: 'bag' } : choices(reach)[0];
            return bed ? words(bed) : null;
        },
    };
}
