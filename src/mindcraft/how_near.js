// SPDX-License-Identifier: CC0-1.0
// How near each bot is to someone who said something in open chat (src/agent/addressing/). No bot sees where the others
// stand, or knows whom they spoke with, so each tells it of itself, and all of them get the same table to decide from.
const WAIT_MS = 400;  // for a bot that is slow to answer: the line waits as long
const KEPT_MS = 1000; // the bots hear a line at about the same time, and the table has to be one for all of them

const numberOr = value => (Number.isFinite(value) ? value : null);

/**
 * @param {() => Record<string, {in_game: boolean, socket: object|null}>} connections - every bot's
 * @returns {(name: string) => Promise<Record<string, {spoke: number|null, distance: number|null}|null>>} what each bot in
 *   the game tells of itself and that person; null for one that answers no open chat of theirs, or not in time
 */
export function createHowNear(connections, { waitMs = WAIT_MS, keptMs = KEPT_MS } = {}) {
    const tables = new Map(); // name -> the table being put together, or just told
    const askOne = (socket, name) => new Promise(resolve => {
        socket.timeout(waitMs).emit('how-near', name, (error, told) => {
            resolve(error || !told || typeof told !== 'object' ? null : { spoke: numberOr(told.spoke), distance: numberOr(told.distance) });
        });
    });
    return name => {
        if (!tables.has(name)) {
            const bots = Object.entries(connections()).filter(([, { in_game, socket }]) => in_game && socket);
            tables.set(name, Promise.all(bots.map(async ([bot, { socket }]) => [bot, await askOne(socket, name)])).then(Object.fromEntries));
            setTimeout(() => tables.delete(name), keptMs).unref?.();
        }
        return tables.get(name);
    };
}
