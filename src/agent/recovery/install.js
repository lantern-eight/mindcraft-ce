// SPDX-License-Identifier: CC0-1.0
// Stuck recovery as a module of the agent: when it is on, and what it sets up.
//
// It is behind its own setting (`stuck_recovery`) and needs nothing else from this fork. It answers the
// walk's last resorts (the LAST_RESORTS slot, library/points.js), which every walk in skills.js is made through.
// With fair play on, the routes they open are planned by fair legs like any other, and a place the bot backed out of is one
// its legs go round for a while.
import { defineModule, runAlone } from '../framework/index.js';
import { javaNameOf } from '../../utils/mcdata.js';
import { LAST_RESORTS } from '../library/points.js';
import { fairLegsOf } from '../legs/points.js';
import { createHandDig } from './hand_dig.js';
import { createLadder } from './ladder.js';
import { stuckHolder } from '../action/stuck_hold.js';

/** Stuck recovery, as a module of the agent (docs/framework.md). */
export const stuckRecovery = defineModule({
    name: 'stuck_recovery',
    about: 'What a walk tries when it is stuck or shut in',
    enabled: config => config.stuck_recovery === true,
    settings: ['stuck_recovery'],
    setup,
});

/**
 * Sets stuck recovery up on an agent by hand: a test, a live scene, a host of its own.
 * @param {object} agent
 * @param {object} [options] - the module's options (see `setup`), and `config`, the settings to go by
 * @returns {object|null} what `setup` returns, or null when the settings leave it off
 */
export const installStuckRecovery = (agent, options) => runAlone(stuckRecovery, agent, options);

/**
 * @param {object} ctx - the module's context
 * @returns {{handDig: object, ladder: object}} what was set up
 */
function setup(ctx) {
    const handDig = createHandDig({ javaNameOf });
    const ladder = createLadder({ handDig, shun: (bot, spot) => fairLegsOf(bot)?.shun?.(spot.x, spot.y, spot.z), holdStuck: stuckHolder(ctx.agent) });
    ctx.provide(LAST_RESORTS, {
        walk: (bot, goal, log, go) => ladder.walk(bot, goal, log, go),
        digPrice: (bot, block) => handDig.price(bot, block),
    });
    return { handDig, ladder };
}
