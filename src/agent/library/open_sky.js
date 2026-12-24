// SPDX-License-Identifier: CC0-1.0
// Whether nothing stands over a spot, up to the sky.
//
// Open air shows nothing, so a bot that goes by what it has seen knows only a few cells of the air over its head,
// however long it looks up, and can't tell from them that it stands in the open. A player can: full daylight falls
// on them. The sky's light runs straight down undimmed through empty air and by one less to every side, so a cell
// that has all of it has no roof (but for glass, which lets it all through).
import { editionOf } from '../edition/index.js';

const FULL = 15;

/**
 * @param {object} bot
 * @param {object} position - a cell the bot is in, whose light a player there sees
 * @returns {boolean} false too where no light can be read, and in a dimension that has no sky
 */
export function openToSky(bot, position) {
    if (String(bot.game?.dimension ?? 'overworld').replace('minecraft:', '') !== 'overworld') return false;
    return editionOf(bot.registry).lightAt(bot, position)?.sky === FULL;
}
