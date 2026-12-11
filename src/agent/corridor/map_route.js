// SPDX-License-Identifier: CC0-1.0
// A long walk routed over Cartography's map, when the map is on.
//
// This fork plans a long walk itself: along a corridor on its tile map (walker.js), a leg at a time, or in
// stretches without corridors. Mindcraft-CE's map service can route one too (library/route_travel.js): it asks
// the service for waypoints round the water and cliffs the map knows of and walks to each in turn. With the map
// on (`cartography_enabled`, and `topography_routing` left on) the route goes first, for every long walk: every
// walk in skills.js ends in goToGoal, which makes its long walk through travel_guide.js, and this is installed
// there. With the map off nothing here runs, and long walks are as they were.
//
// The route goes as far as the map can take it. Where the map can't help, the walk this fork would have made
// takes over: a goal that isn't far, a service that doesn't answer, no route from where the bot stands, or a
// route that ends at the edge of the land the map knows (under fair play, all it knows is what the bot has
// seen), where the corridor walk carries on over land nobody has mapped. A hand-back on the way (hurt,
// hungry, night, a player near, a much longer way) ends the walk where the bot stands, as a corridor walk's does,
// and goes by the same list of limits (`topography_handback`, hand_back.js).
//
// Each waypoint of the route is walked by goToGoal again, so fair legs, the trail, tool care and stuck recovery
// all walk it. A leg is no new long walk to route: while a route is under way for the bot, a long walk inside it
// is the one this fork would make.
import settings from '../settings.js';
import { routeOrNull, routingEnabled } from '../library/route_travel.js';
import { setMapRoute } from '../library/travel_guide.js';
import { handBackLimits } from './hand_back.js';

// A route given up before the bot got this far from where it set out hasn't got anywhere.
const NO_START = 3;

const routing = new WeakSet(); // bots on a routed walk

/**
 * Where a pathfinder goal sends the bot, for the route: x and z, the height when the goal has one, and how close
 * counts. Null for a goal with no fixed place (following a mob, getting away from something).
 * @param {object} goal
 * @returns {{x: number, y: number|null, z: number, closeness: number}|null}
 */
export function targetOf(goal) {
    if (!Number.isFinite(goal?.x) || !Number.isFinite(goal?.z)) return null;
    const closeness = Number.isFinite(goal.rangeSq) ? Math.sqrt(goal.rangeSq) : 1;
    return { x: goal.x, y: Number.isFinite(goal.y) ? goal.y : null, z: goal.z, closeness: Math.max(1, closeness) };
}

/**
 * The agent as the route sees it: the same agent, with its profile's `topography_handback` made the whole list
 * of limits (hand_back.js), so a route hands back when a corridor walk would.
 * @param {object} agent
 * @param {object} [config] - the settings
 */
export function withHandBackLimits(agent, config = settings) {
    const profile = agent.prompter?.profile ?? {};
    const limits = handBackLimits(config.topography_handback, profile.topography_handback);
    return Object.create(agent, { prompter: { value: { profile: { ...profile, topography_handback: limits } } } });
}

/**
 * The long walk routed over the map, for travel_guide.js's setMapRoute.
 * @param {object} agent
 * @param {object} [options]
 * @param {Function} [options.route] - routes a trip (routeOrNull's signature: null when it can't help or fails)
 * @param {object} [options.config] - the settings
 * @returns {(bot: object, goal: object, log: Function, options: {between: Function|null, longWalk: Function}) => Promise<object|null>}
 */
export function mapRouteFor(agent, { route = routeOrNull, config = settings } = {}) {
    return async (bot, goal, log, { between = null, longWalk }) => {
        const ownWalk = () => longWalk(bot, goal, log, { between });
        if (bot !== agent.bot || routing.has(bot) || !routingEnabled(agent)) return ownWalk();
        const target = targetOf(goal);
        if (!target) return ownWalk();
        const from = bot.entity.position.clone();
        let result;
        routing.add(bot);
        try {
            result = await route(withHandBackLimits(agent, config), { x: target.x, y: target.y, z: target.z }, { closeness: target.closeness });
        } finally {
            routing.delete(bot);
        }
        // Not far, no answer from the service, or a route that failed: the walk this fork would have made.
        if (!result) return ownWalk();
        if (result.status === 'ok') { log(bot, result.text); return null; }
        if (result.status === 'cancelled') return { handBack: result.text };
        const here = bot.entity.position;
        const gotOn = Math.hypot(here.x - from.x, here.z - from.z) >= NO_START;
        if (result.code === 'frontier' || (result.code === 'route_blocked' && !gotOn)) {
            log(bot, result.code === 'frontier'
                ? 'The map ends here; going on over land it has no route for.'
                : 'The map has no route from here; going on without it.');
            return ownWalk();
        }
        log(bot, result.text);
        return { handBack: result.text };
    };
}

/**
 * Puts the routed long walk in place for the agent. It asks at each walk whether the map is on, so a profile or
 * a setting changed later is followed.
 * @param {object} agent
 */
export function installMapRouting(agent) {
    setMapRoute(mapRouteFor(agent));
}
