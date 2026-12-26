// SPDX-License-Identifier: CC0-1.0
// What the bot is spending this moment on, in one word, so that a run's hours can be added up. Plain code: it is handed
// how the bot stands and reads nothing itself.

/**
 * The kinds of time there are, in the order a report lists them.
 * - `working`: an action is under way (digging, crafting, smelting, building), and the bot isn't walking.
 * - `walking`: it is getting somewhere.
 * - `thinking`: nothing is under way but a request to a model, whose answer it waits for.
 * - `hiding`: asleep, or making or keeping a shelter for the night.
 * - `danger`: fighting, fleeing, or getting itself out of water, lava or fire.
 * - `stuck`: on a walk that gets nowhere, or getting unstuck.
 * - `idle`: nothing is under way, and nothing is being asked.
 * - `dead`: from a death to the respawn.
 */
export const ACTIVITIES = Object.freeze(['working', 'walking', 'thinking', 'hiding', 'danger', 'stuck', 'idle', 'dead']);

const NIGHT = /^(?:action:(?:shelter|goToBed)|mode:nights)$/;
const DANGER = /^(?:action:(?:attack|attackPlayer)|mode:(?:self_preservation|self_defense|aggression|cowardice|\w+_safety))$/;
/** How long a walk may stand in one place before it is taken for stuck, in seconds: a turn of the head, a door, a look. */
export const STANDS_S = 10;
/** Blocks a second from which the bot is taken to be walking. A sneak along an edge is slower, and is part of the work. */
export const WALKS = 0.8;

/**
 * @param {object} moment
 * @param {boolean} moment.alive
 * @param {boolean} [moment.sleeping]
 * @param {string} [moment.action] - the action under way, as the action manager labels it, or empty for none
 * @param {boolean} [moment.gettingUnstuck] - whether a walk is at its last resorts
 * @param {boolean} [moment.shutIn] - whether the bot is shut in a shelter of its own
 * @param {boolean} [moment.onRoute] - whether it is following a route
 * @param {boolean} [moment.handsBusy] - whether it is digging or placing
 * @param {number} [moment.speed] - blocks a second, since the last look
 * @param {number} [moment.stillFor] - seconds it has followed a route since it last got anywhere, dug or placed something
 * @param {boolean} [moment.asking] - whether a request to a model is out
 * @returns {string} one of ACTIVITIES
 */
export function activityOf({ alive, sleeping = false, action = '', gettingUnstuck = false, shutIn = false, onRoute = false, handsBusy = false, speed = 0, stillFor = 0, asking = false }) {
    if (!alive) return 'dead';
    if (sleeping || NIGHT.test(action)) return 'hiding';
    if (DANGER.test(action)) return 'danger';
    if (action) {
        if (action === 'mode:unstuck' || gettingUnstuck || (onRoute && !handsBusy && stillFor >= STANDS_S)) return 'stuck';
        return speed >= WALKS && !handsBusy ? 'walking' : 'working';
    }
    if (shutIn) return 'hiding';
    return asking ? 'thinking' : 'idle';
}

/** Adds up time by activity, and hands out what was added since the last time it was asked. */
export class Tally {
    constructor() { this.ms = {}; }
    add(activity, ms) { this.ms[activity] = (this.ms[activity] ?? 0) + ms; }
    take() {
        const taken = this.ms;
        this.ms = {};
        return taken;
    }
}
