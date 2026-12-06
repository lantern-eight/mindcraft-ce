// SPDX-License-Identifier: CC0-1.0
// Turns corridor planning on for a bot with fair legs. Called from fair play's install, where the legs are.
//
// It is behind its own setting (`corridors`). On, a long walk is made along a corridor planned on the tile map
// (walker.js) in place of stretches; off, travel is as it was. `corridors_custom` turns parts of the map off:
// `heights: false` leaves out the ground read from world memory (which needs `world_memory` in any case), and
// `far_view: false` the skyline seen from far off.
import settings from '../settings.js';
import { setLongWalk } from '../library/travel_guide.js';
import { walkCorridor } from './walker.js';
import { memorySurvey } from './survey.js';

/**
 * @param {object} bot
 * @param {object} [options]
 * @param {object} [options.config] - the settings to go by
 * @param {() => object|null} [options.getMemory] - world memory, when it is on
 * @param {((bot: object, map: object) => void)|null} [options.farView] - writes the skyline the bot sees into the map
 * @param {((bot: object, each: () => void) => Promise<unknown>)|null} [options.lookRound] - turns the bot to the
 *   ways it hasn't looked lately, calling `each` at every look; used with the far view, which sees the way faced
 * @returns {{heights: boolean, farView: boolean}|null} what was installed, or null when the setting is off
 */
export function installCorridors(bot, { config = settings, getMemory = () => null, farView = null, lookRound = null } = {}) {
    // Only an outright `true` turns it on, so a config that leaves the key out walks in stretches.
    if (config.corridors !== true) { setLongWalk(null); return null; }
    const custom = config.corridors_custom ?? {};
    const isSolid = name => bot.registry?.blocksByName?.[name]?.boundingBox === 'block';
    const heights = custom.heights !== false ? memorySurvey({ getMemory, isSolid }) : null;
    const far = custom.far_view !== false ? farView : null;
    const survey = heights || far ? (b, map) => { heights?.(b, map); far?.(b, map); } : null;
    setLongWalk((b, goal, log, options) => walkCorridor(b, goal, log, { ...options, survey, glance: far, lookRound: far ? lookRound : null }));
    return { heights: Boolean(heights), farView: Boolean(far) };
}
