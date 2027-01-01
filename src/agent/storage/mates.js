// SPDX-License-Identifier: CC0-1.0
// Chests shared among bots that play together (`share_chests`).
//
// Each bot tells the others, through the MindServer (src/mindcraft/shared_chests.js), of the chests it put down itself
// and that are its own or everyone's. Nothing else makes a chest shared: not a bot's word about a chest somebody else
// put down, and a chest it put down for a player stays that player's. What a bot tells is all of them in the dimension it
// is in, each time that changes, so a chest it dug up, or that turned out to be a player's, is no longer among them.
//
// What it hears says only whose a chest is. The bot still has to see the chest, or remember it, like any other.
import { ME, SHARED } from './chest_book.js';

const keyOf = (x, y, z) => `${x},${y},${z}`;

/** The chests a bot's mates share with it, as they told them last: those of the dimension it is in. */
export function createMates() {
    let heard = null;
    const byCell = new Map(); // "x,y,z" -> the chest, a double one under both of its cells
    return {
        /** All that is shared in a world and dimension (`scope`) now, `{by, x, y, z, also, name}` each. */
        hear({ scope, chests }, self) {
            heard = scope;
            byCell.clear();
            for (const chest of chests) for (const cell of [chest, chest.also]) if (cell && chest.by !== self) byCell.set(keyOf(cell.x, cell.y, cell.z), chest);
        },
        /** What the chest book of one world and dimension asks of them. */
        in: scope => ({
            at: (x, y, z) => (scope === heard ? byCell.get(keyOf(x, y, z)) ?? null : null),
            /** The chest at a cell is gone: the bot dug it up, or put another there. Its maker finds out by itself. */
            drop(x, y, z) { if (scope === heard) byCell.delete(keyOf(x, y, z)); },
            list: () => (scope === heard ? [...new Set(byCell.values())] : []),
        }),
    };
}

const told = ({ x, y, z, also, name }) => ({ x, y, z, also: also ? { x: also.x, y: also.y, z: also.z } : null, name });

/**
 * Tells the others of the bot's chests and hears of theirs, for as long as the module is on.
 * @param {object} ctx - the module's context
 * @param {object} options
 * @param {() => object} options.book - the chest book for the world the bot is in now
 * @param {object} options.mates - createMates', which the book asks
 * @param {object} options.socket - the one to the MindServer
 * @returns {{tell: () => void}} `tell`, for after a change of the book
 */
export function shareChests(ctx, { book, mates, socket }) {
    let last = null;
    const hear = shared => { if (typeof shared?.scope === 'string' && Array.isArray(shared.chests)) mates.hear(shared, ctx.agent.name); };
    const tell = () => {
        const { scope, list } = book();
        const mine = { scope, chests: [ME, SHARED].flatMap(owner => list({ owner })).filter(({ madeBy }) => madeBy === ME).map(told) };
        const written = JSON.stringify(mine);
        if (written === last) return;
        last = written;
        socket.emit('chests-told', mine, hear);
    };
    ctx.listen(socket, 'chests', hear);
    ctx.at('scope', tell); // in a bot that plays already this happens at once
    ctx.own(() => { socket.emit('chests-kept'); }); // switched off while the bot plays
    return { tell };
}
