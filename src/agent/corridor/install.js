// SPDX-License-Identifier: CC0-1.0
// This fork's routing, as a module: the legs a walk is made on, and the corridors a long walk is planned along.
//
// The legs (legs/fair_legs.js) plan over what the bot may know. Under fair play that is what it has seen, when
// its rules have routes planned so; the module asks for the rules of sight in force and for what the bot
// perceives (perception/points.js), and fair play answers. With no rules in force nothing limits what the bot
// may know, and the legs are given a view of every block the server has sent.
//
// Corridors are behind their own setting (`corridors`). On, a long walk is made along a corridor planned on the
// tile map (walker.js) in place of stretches; off, travel is as it was. `corridors_custom` turns parts of the map
// off: `heights: false` leaves out the ground read from world memory (which needs `world_memory` in any case),
// and `far_view: false` the skyline seen from far off, and `hand_back: false` the walk's stopping to hand the
// trip back when something changes on the way (hand_back.js). When it stops is `topography_handback`, the same
// list a route over Cartography's map goes by.
import settings from '../settings.js';
import { defineModule, kernelFor, kernelOf, runAlone } from '../framework/index.js';
import { LONG_WALK, MAP_ROUTE } from '../library/points.js';
import { walkCorridor, takeHandBack } from './walker.js';
import { memorySurvey } from './survey.js';
import { handBackLimits } from './hand_back.js';
import { worldQueries } from '../library/world_queries.js';
import { createPerception } from '../perception/perception.js';
import { sightRules } from '../perception/rules.js';
import { givenUpAt, installFairLegs, walkOnLegs, wayPriceAt } from '../legs/fair_legs.js';
import { walkInStretches } from '../legs/stretches.js';
import { farView } from '../perception/skyline.js';
import { lookAround, lookUpAround } from '../perception/look_around.js';
import { PERCEPTION, SIGHT_RULES } from '../perception/points.js';
import { WALK_GLANCE } from '../body/points.js';
import { GIVEN_UP, WAY_PRICE, WORLD_MEMORY } from '../memory/points.js';
import { mapRouteFor } from './map_route.js';
import { stuckHolder } from '../action/stuck_hold.js';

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
 * @param {((bot: object) => Promise<unknown>)|null} [options.lookUp] - turns the bot round looking up, for a climb out of a hollow
 * @param {(bot: object) => () => void} [options.holdStuck] - holds the agent's stuck handling while the walk
 *   climbs out of a hollow (recovery/install.js's stuckHolder)
 * @returns {{walk: Function, parts: {heights: boolean, farView: boolean, handBack: boolean}}|null} the long walk
 *   along a corridor (the answer to travel's `LONG_WALK`, library/points.js) and which parts of the map it goes
 *   by, or null when the setting is off
 */
export function corridorWalk(bot, { config = settings, profile = null, getMemory = () => null, farView = null, lookRound = null, lookUp = null, holdStuck = null } = {}) {
    // Only an outright `true` turns it on, so a config that leaves the key out walks in stretches.
    if (config.corridors !== true) return null;
    const custom = config.corridors_custom ?? {};
    const isSolid = name => bot.registry?.blocksByName?.[name]?.boundingBox === 'block';
    const heights = custom.heights !== false ? memorySurvey({ getMemory, isSolid }) : null;
    const far = custom.far_view !== false ? farView : null;
    const survey = heights || far ? (b, map) => { heights?.(b, map); far?.(b, map); } : null;
    const handBack = custom.hand_back !== false ? selfAndOthers(handBackLimits(settings.topography_handback, config.topography_handback, profile?.topography_handback)) : null;
    const walk = async (b, goal, log, options) => {
        await walkCorridor(b, goal, log, { ...options, survey, glance: far, lookRound: far ? lookRound : null, lookUp, handBack, holdStuck });
        const handedBack = takeHandBack(b);
        return handedBack ? { handBack: handedBack } : null;
    };
    return { walk, parts: { heights: Boolean(heights), farView: Boolean(far), handBack: Boolean(handBack) } };
}

export const routing = defineModule({
    name: 'routing',
    about: 'Long walks routed over the map; legs that plan over what the bot may know, and corridors for long walks on them',
    settings: ['corridors', 'corridors_custom', 'topography_handback'],
    // The legs plan under the rules of sight in force when the bot's plugins are loaded.
    follows: ['fair_play'],
    setup,
});

/**
 * This fork's routing for a bot.
 *
 * For every bot, a long walk is routed over Cartography's map first, when the map is on.
 *
 * Under fair play whose rules have routes planned over what the bot has seen, the bot walks on fair legs that
 * plan over what it perceives, and a long walk on them goes by corridor when `corridors` is on. Under rules that
 * leave route planning alone, travel is stock Mindcraft-CE's.
 *
 * With fair play off and `corridors` on, the legs are given a view that sees every block the server has sent:
 * they plan over all of it, as the stock pathfinder does, and bring what they add to it (the look at the way
 * ahead, going round what failed, knowing when the bot is underground). The corridor map is the same as under
 * fair play: the ground world memory holds, when it is on, the skyline, the trail and what failed. With
 * `corridors` off, travel is stock Mindcraft-CE's.
 * Whether the bot walks on these legs is decided once every module of the agent is set up, when its plugins are
 * loaded: the rules of sight are whoever's answers them, set up before routing or after it.
 * @param {object} agent - the CE Agent
 * @param {object} [options]
 * @param {object} [options.config] - the settings to go by
 * @returns {object|null} what the bot walks by (`routingOf`). An agent that has routing already is left as it is
 */
export function installRouting(agent, options) {
    if (!kernelFor(agent).module(routing.name)) runAlone(routing, agent, options);
    return routingOf(agent);
}

/**
 * What an agent's bot walks by under this fork's routing: `perception`, what its legs plan over, `legs`, and
 * `corridors`, which parts of the map its corridors go by (null with `corridors` off).
 * @param {object} agent
 * @returns {object|null} null when the bot walks as stock, has no routing, or its plugins are not loaded yet
 */
export const routingOf = agent => kernelOf(agent)?.module(routing.name)?.handle?.walking ?? null;

/** Every loaded block counts as seen, all round. */
const WHOLE_VIEW = sightRules({ sight: 'all', fov_degrees: 360 });

function setup(ctx) {
    const { agent, bot, config, profile } = ctx;
    // A long walk is routed over Cartography's map first, when the map is on, whatever the bot walks on.
    ctx.provide(MAP_ROUTE, mapRouteFor(agent));
    // What a way the bot remembers pays at a spot, and where its legs gave up: a way into such a place is left to
    // ordinary travel, which goes round it.
    ctx.provide(WAY_PRICE, point => wayPriceAt(bot, point));
    ctx.provide(GIVEN_UP, point => givenUpAt(bot, point));
    // The legs are the module's from the plugins on, when every module is set up and the rules of sight in force
    // are whoever's answers them.
    const handle = { walking: null };
    ctx.at('plugins', life => { handle.walking = walkOn(life, { agent, bot, merged: { ...config, ...profile }, profile }); });
    return handle;
}

/**
 * The legs, and the corridors on them, for the rest of the bot's life: under rules of sight that have routes
 * planned over what the bot has seen, or with none in force and `corridors` on. Otherwise travel is stock.
 * @param {object} ctx - the context of the plugins' lifetime: what is attached here lasts as long as the module
 * @returns {object|null} what the bot walks by (`routingOf`), or null when travel is stock
 */
function walkOn(ctx, { agent, bot, merged, profile }) {
    const rules = ctx.ask(SIGHT_RULES);
    if (rules ? rules.route_planning !== 'seen' : merged.corridors !== true) return null;

    const handle = {
        /** What the legs plan over: what the bot perceives under the rules in force, or its view of everything. */
        get perception() { return rules ? ctx.ask(PERCEPTION) : whole; },
        /** The legs the bot walks on, once it has spawned with a pathfinder. */
        get legs() { return legs; },
        corridors: null,
    };
    // With no rules in force, a view of everything, one for each world and dimension the bot is in.
    let whole = null;
    if (!rules) {
        ctx.at('scope', life => {
            if (!bot.registry) return;
            const view = whole = createPerception({ bot, rules: WHOLE_VIEW });
            view.start();
            life.own(() => { view.stop(); if (whole === view) whole = null; });
        });
    }
    const getPerception = () => handle.perception;

    // Routes and walks go by the legs, once the bot has them. The pathfinder is there from the bot's spawn. The legs
    // ask for the view each time they need it, so they keep working when a new dimension brings a new one, and
    // outlive a respawn.
    let legs = null;
    walkOnLegs(ctx, () => legs);
    ctx.at('spawn', () => {
        if (!bot.pathfinder || !handle.perception || legs) return;
        legs = installFairLegs(bot, {
            getPerception,
            // Under rules of sight, the mobs and players the world's queries answer with; else all the view holds.
            getEntities: rules ? () => worldQueries(bot).entities(bot) : undefined,
            // A glance asked of the walking look (fairplay/walking_gaze.js), when something tilts it.
            glance: (pitch, ms) => ctx.ask(WALK_GLANCE)?.(pitch, ms),
        });
    });
    // They stop when the bot leaves the server, and when the module is taken off the agent.
    const stopLegs = () => { legs?.stop(); legs = null; };
    ctx.listen(bot, 'end', stopLegs);
    ctx.own(stopLegs);
    // A long walk on those legs is planned along a corridor, when `corridors` is on, and else made in stretches.
    const corridors = corridorWalk(bot, {
        config: merged, profile, getMemory: () => ctx.ask(WORLD_MEMORY) ?? null, farView: farView(bot, { getPerception }),
        // A bot that sees only the way it faces turns to look before it plans, every way afresh: a way it
        // faced a moment ago was not looked at for the land far off. One that sees all round never turns.
        lookRound: rules ? (b, each) => lookAround(b, { since: Date.now(), each }) : null,
        lookUp: rules ? lookUpAround : null,
        holdStuck: stuckHolder(agent),
    });
    ctx.provide(LONG_WALK, corridors?.walk ?? walkInStretches);
    handle.corridors = corridors?.parts ?? null;

    if (!rules) console.log('[corridors] On, with fair play off.');
    return handle;
}
