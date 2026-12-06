// SPDX-License-Identifier: CC0-1.0
// Turns stuck recovery on for an agent. Called once from agent.js.
//
// It is behind its own setting (`stuck_recovery`) and needs nothing else from this fork. It installs the
// walk's last resorts (library/last_resort.js), which every walk in skills.js is made through. With fair play
// on, the routes they open are planned by fair legs like any other, and a place the bot backed out of is one
// its legs go round for a while.
import settings from '../settings.js';
import { javaNameOf } from '../../utils/mcdata.js';
import { setLastResorts } from '../library/last_resort.js';
import { fairLegsOf } from '../fairplay/fair_legs.js';
import { createHandDig } from './hand_dig.js';
import { createLadder } from './ladder.js';

/**
 * @param {object} agent
 * @param {object} [options]
 * @param {object} [options.config] - the settings to go by
 * @returns {{handDig?: object, ladder?: object}|null} what was installed, or null when the setting is off
 */
export function installStuckRecovery(agent, { config = settings } = {}) {
    // Only an outright `true` turns it on, so a config that leaves the key out gets stock behavior.
    const installed = {};
    if (config.stuck_recovery === true) {
        const handDig = createHandDig({ javaNameOf });
        const ladder = createLadder({ handDig, shun: (bot, spot) => fairLegsOf(bot)?.shun?.(spot.x, spot.y, spot.z) });
        setLastResorts({
            walk: (bot, goal, log, go) => ladder.walk(bot, goal, log, go),
            digPrice: (bot, block) => handDig.price(bot, block),
        });
        Object.assign(installed, { handDig, ladder });
    }
    return Object.keys(installed).length ? installed : null;
}
