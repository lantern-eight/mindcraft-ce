// SPDX-License-Identifier: CC0-1.0
// Where !recall asks whose a remembered chest is.
//
// World memory remembers chests and what was in the ones the bot opened, but not whose they are: that is what
// chest sorting's chest book was told. A module can install, for a bot, a way to say whose a remembered chest
// is; chest sorting installs one that asks its book. With nothing installed, !recall says nothing of owners.
// It lives here, between the two, so that neither module needs the other to be on.

const owners = new WeakMap(); // bot -> (thing: {x, y, z, name}) => string|null

/**
 * Installs the way for one bot, or removes it with null.
 * @param {object} bot
 * @param {((thing: {x: number, y: number, z: number, name: string}) => string|null)|null} way - a word or two
 *   on whose the chest at this spot is ("Alex's", "your own", "shared", "loot", "unclaimed"), or null for a
 *   thing that is no chest
 */
export function setChestOwners(bot, way) {
    if (way) owners.set(bot, way);
    else owners.delete(bot);
}

/** The way installed for this bot, or one that knows nothing. */
export function chestOwnersOf(bot) {
    return owners.get(bot) ?? (() => null);
}
