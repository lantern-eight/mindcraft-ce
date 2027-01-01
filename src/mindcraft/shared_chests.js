// SPDX-License-Identifier: CC0-1.0
// The chests that the bots of this MindServer share (`share_chests`): each tells which it put down itself, and the others in
// that world and dimension are told. A chest counts as its maker said last, and nobody else can share it. Nothing is kept on
// disk: a bot has its chests in its own chest book (src/agent/storage/), and tells of them when it comes into the game.
const MOST_CHESTS = 1000; // of one bot, in one dimension
const LONGEST = 300;

const isCell = cell => [cell?.x, cell?.y, cell?.z].every(Number.isInteger);
const cellOf = ({ x, y, z }) => ({ x, y, z });
const isName = text => typeof text === 'string' && text.length > 0 && text.length <= LONGEST;

/**
 * @param {object} options
 * @param {(name: string) => object|null} options.socketOf - a bot's socket while it is connected
 * @param {(name: string) => boolean} options.isBot - whether this MindServer has a bot of that name
 */
export function createSharedChests({ socketOf, isBot }) {
    const told = new Map();   // a world and dimension (the bots' scope) -> bot -> its chests there
    const homes = new Map();  // bot -> where it is

    const sharedIn = scope => ({ scope, chests: [...(told.get(scope) ?? [])].filter(([by]) => isBot(by)).flatMap(([by, chests]) => chests.map(chest => ({ by, ...chest }))) });
    const tellOthers = (scope, but) => { for (const [name, home] of homes) if (home === scope && name !== but) socketOf(name)?.emit('chests', sharedIn(scope)); };

    return {
        /**
         * A bot tells of all the chests it shares where it is now.
         * @returns {{scope: string, chests: object[]}|null} all that is shared there, its own too; null for what makes no sense
         */
        told(name, given) {
            const { scope, chests } = given ?? {};
            if (!isName(scope) || !Array.isArray(chests)) return null;
            const mine = chests.slice(0, MOST_CHESTS).filter(chest => isCell(chest) && isName(chest.name))
                .map(({ also, name: block, ...chest }) => ({ ...cellOf(chest), also: isCell(also) ? cellOf(also) : null, name: block }));
            if (!told.has(scope)) told.set(scope, new Map());
            const changed = JSON.stringify(told.get(scope).get(name) ?? []) !== JSON.stringify(mine);
            told.get(scope).set(name, mine);
            homes.set(name, scope);
            if (changed) tellOthers(scope, name);
            return sharedIn(scope);
        },
        /** A bot is no longer connected. Its chests still stand, and stay shared. */
        left(name) { homes.delete(name); },
        /** A bot keeps its chests to itself from now on, and hears of no others. */
        kept(name) {
            homes.delete(name);
            for (const [scope, makers] of told) if (makers.delete(name)) tellOthers(scope, name);
        },
        clear() { told.clear(); homes.clear(); },
    };
}

/**
 * Takes what one connection says of chests.
 * @param {object} socket
 * @param {object} chests - createSharedChests'
 * @param {() => string|null} botOf - which bot is at the other end
 */
export function serveSharedChests(socket, chests, botOf) {
    socket.on('chests-told', (given, callback) => {
        const name = botOf(), shared = name ? chests.told(name, given) : null;
        if (typeof callback === 'function') callback(shared);
    });
    socket.on('chests-kept', () => { const name = botOf(); if (name) chests.kept(name); });
}
