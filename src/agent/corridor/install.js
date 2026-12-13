// SPDX-License-Identifier: CC0-1.0
// Turns corridor planning on for a bot with fair legs. With fair play on, it is called from fair play's install,
// where the legs are. With fair play off, installRouting gives the bot the legs itself, planning over every block
// the server has sent, and corridors on them.
//
// It is behind its own setting (`corridors`). On, a long walk is made along a corridor planned on the tile map
// (walker.js) in place of stretches; off, travel is as it was. `corridors_custom` turns parts of the map off:
// `heights: false` leaves out the ground read from world memory (which needs `world_memory` in any case), and
// `far_view: false` the skyline seen from far off, and `hand_back: false` the walk's stopping to hand the trip
// back when something changes on the way (hand_back.js). When it stops is `topography_handback`, the same list a
// route over Cartography's map goes by.
import settings from '../settings.js';
import { defineModule, runAlone } from '../framework/index.js';
import { setLongWalk } from '../library/travel_guide.js';
import { walkCorridor, takeHandBack } from './walker.js';
import { memorySurvey } from './survey.js';
import { handBackLimits } from './hand_back.js';
import { worldQueries } from '../library/world_queries.js';
import { createPerception } from '../perception/perception.js';
import { sightRules } from '../perception/rules.js';
import { installFairLegs, lookOnWalks } from '../legs/fair_legs.js';
import { farView } from '../perception/skyline.js';
import { installMapRouting } from './map_route.js';
import { stuckHolder } from '../recovery/install.js';

/**
 * What the hand-back weighs: the bot's health and food, the time of day, and the other players near it, as the
 * world queries give them (with fair play, the players it perceives), with the limits it goes by.
 */
function selfAndOthers(limits) {
    return bot => {
        const here = bot.entity?.position;
        const players = here && limits.playerNear !== null ? worldQueries(bot).entities(bot)
            .filter(entity => entity.type === 'player' && entity.username && entity.username !== bot.username
                && entity.position?.distanceTo(here) <= limits.playerNear)
            .map(entity => entity.username) : [];
        return { health: bot.health, food: bot.food, timeOfDay: bot.time?.timeOfDay, players, limits };
    };
}

/**
 * @param {object} bot
 * @param {object} [options]
 * @param {object} [options.config] - the settings to go by
 * @param {object} [options.profile] - the bot's profile, whose `topography_handback` is laid over the settings'
 * @param {() => object|null} [options.getMemory] - world memory, when it is on
 * @param {((bot: object, map: object) => void)|null} [options.farView] - writes the skyline the bot sees into the map
 * @param {((bot: object, each: () => void) => Promise<unknown>)|null} [options.lookRound] - turns the bot to the
 *   ways it hasn't looked lately, calling `each` at every look; used with the far view, which sees the way faced
 * @param {(bot: object) => () => void} [options.holdStuck] - holds the agent's stuck handling while the walk
 *   climbs out of a hollow (recovery/install.js's stuckHolder)
 * @returns {{heights: boolean, farView: boolean, handBack: boolean}|null} what was installed, or null when the setting is off
 */
export function installCorridors(bot, { config = settings, profile = null, getMemory = () => null, farView = null, lookRound = null, holdStuck = null } = {}) {
    // Only an outright `true` turns it on, so a config that leaves the key out walks in stretches.
    if (config.corridors !== true) { setLongWalk(null); return null; }
    const custom = config.corridors_custom ?? {};
    const isSolid = name => bot.registry?.blocksByName?.[name]?.boundingBox === 'block';
    const heights = custom.heights !== false ? memorySurvey({ getMemory, isSolid }) : null;
    const far = custom.far_view !== false ? farView : null;
    const survey = heights || far ? (b, map) => { heights?.(b, map); far?.(b, map); } : null;
    const handBack = custom.hand_back !== false ? selfAndOthers(handBackLimits(settings.topography_handback, config.topography_handback, profile?.topography_handback)) : null;
    setLongWalk(async (b, goal, log, options) => {
        await walkCorridor(b, goal, log, { ...options, survey, glance: far, lookRound: far ? lookRound : null, handBack, holdStuck });
        const handedBack = takeHandBack(b);
        return handedBack ? { handBack: handedBack } : null;
    });
    return { heights: Boolean(heights), farView: Boolean(far), handBack: Boolean(handBack) };
}

export const routing = defineModule({
    name: 'routing',
    about: 'Long walks routed over the map, and over corridors of ground the bot knows when fair play is off',
    setup,
});

/**
 * This fork's routing for a bot with fair play off: corridors over the land, and fair legs walking each leg. And for
 * every bot, with fair play on or off: a long walk routed over Cartography's map first, when the map is on.
 * Fair play installs both itself when it is on. Off, nothing limits what the bot may know, so the legs are given
 * a view that sees every block the server has sent: they plan over all of it, as the stock pathfinder does, and
 * bring what they add to it (the look at the way ahead, going round what failed, knowing when the bot is
 * underground). The corridor map is the same as under fair play: the ground world memory holds, when it is on,
 * the skyline, the trail and what failed. Only with `corridors` on: off, travel is stock Mindcraft-CE's.
 * @param {object} agent - the CE Agent, after fair play and world memory are set up
 * @param {object} [options]
 * @param {object} [options.config] - the settings to go by
 * @returns {object|null} the routing handle (also on agent.routing), or null when fair play is on or corridors off
 */
export const installRouting = (agent, options) => runAlone(routing, agent, options);

function setup(ctx) {
    const { agent, bot, config } = ctx;
    // A long walk is routed over Cartography's map first, when the map is on, with fair play on or off.
    installMapRouting(agent);
    const merged = { ...config, ...(agent.prompter?.profile ?? {}) };
    if ((merged.fair_play ?? 'off') !== 'off' || merged.corridors !== true) return null;
    // A walk by the pathfinder's goto goes by the legs, once the bot has them.
    lookOnWalks(ctx);
    // Every loaded block counts as seen, all round.
    const rules = sightRules({ sight: 'all', fov_degrees: 360 });
    const handle = { perception: null, legs: null, corridors: null };
    const getPerception = () => handle.perception;
    const onSpawn = () => {
        if (!bot.pathfinder || !bot.registry) return;
        // A new dimension is new land: a view of its own.
        if (handle.perception && handle.dimension === bot.game?.dimension) return;
        handle.perception?.stop();
        handle.dimension = bot.game?.dimension;
        handle.perception = createPerception({ bot, rules });
        handle.perception.start();
        handle.legs ??= installFairLegs(bot, { getPerception });
        // The bot sees all round at once, so it never turns to look before planning.
        handle.corridors ??= installCorridors(bot, { config: merged, profile: agent.prompter?.profile, getMemory: () => agent.worldMemory ?? null,
            farView: farView(bot, { getPerception }), holdStuck: stuckHolder(agent) });
    };
    bot.on('spawn', onSpawn);
    bot.on('end', () => handle.perception?.stop());
    if (bot.entity?.position && bot.registry) onSpawn(); // already spawned (tests, late install)
    agent.routing = handle;
    console.log('[corridors] On, with fair play off.');
    return handle;
}
