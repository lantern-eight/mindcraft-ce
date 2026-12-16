// SPDX-License-Identifier: CC0-1.0
// Whether an entity is alive: a player or a mob. An item lying on the ground, an experience orb, an arrow, a boat
// or an armor stand is not: it isn't looked at as a mob is, and it doesn't stand in a gate.

// The kinds of the game's entities that are alive, as the game data names them.
const ALIVE = new Set(['player', 'mob', 'hostile', 'animal', 'passive', 'ambient', 'water_creature']);

/**
 * @param {object} bot - for its registry, which gives each kind of entity its type
 * @param {object} entity - with its name, and the type mineflayer gave it
 * @returns {boolean}
 */
export function isAlive(bot, entity) {
    return ALIVE.has(bot?.registry?.entitiesByName?.[entity?.name]?.type ?? entity?.type);
}
