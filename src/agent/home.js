// SPDX-License-Identifier: CC0-1.0
// Where the bot's home is, for everything that asks: a place saved by that name always, and with none saved where its own
// chest, furnace and bed stand, as world memory works it out (memory/home.js).
import { ask } from './framework/index.js';
import { WORLD_MEMORY } from './memory/points.js';
import { HOMES, savedPlacesOf } from './points.js';

/** The place saved by a name, in whatever capitals it was written: a model or a player often saves "Home". */
function savedAs(agent, name) {
    const saved = savedPlacesOf(agent), wanted = String(name).trim().toLowerCase();
    const exact = saved?.recallPlace?.(name);
    const [as, spot] = exact ? [name, exact] : Object.entries(saved?.getJson?.() ?? {}).find(([key]) => key.toLowerCase() === wanted) ?? [];
    return Array.isArray(spot) ? { name: as, x: spot[0], y: spot[1], z: spot[2] } : null;
}

/**
 * A place doesn't say which dimension it was saved in, and a home is nearly always in the overworld: whoever asks says
 * nothing of one elsewhere.
 * @param {object} agent
 * @returns {{name: string, x: number, y: number, z: number, has?: string[]}|null} `has`: what of the bot's own stands there,
 *   of a home that was worked out
 */
export function homeOf(agent) {
    for (const name of HOMES) { const saved = savedAs(agent, name); if (saved) return saved; }
    const home = ask(agent, WORLD_MEMORY)?.home?.() ?? null;
    return home && { name: HOMES[0], x: home.x, y: home.y, z: home.z, has: home.has };
}

/** The place saved by a name, or the bot's home for a name of that when none is saved by it; or null. */
export const placeOf = (agent, name) => savedAs(agent, name) ?? (HOMES.includes(String(name).trim().toLowerCase()) ? homeOf(agent) : null);

/** "your chest, bed and furnace": what of the bot's own stands at a home that was worked out. */
export const ownAt = ({ has }) => `your ${has.slice(0, -1).join(', ')} and ${has.at(-1)}`;
