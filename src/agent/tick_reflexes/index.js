// SPDX-License-Identifier: CC0-1.0
// Mindcraft-CE's tick reflexes as a module: what the bot does on every physics tick, whatever else moves it
// (reflexes.js): a ghast's fireball batted back, a swooping phantom hit, the shield raised against what is shot
// at the bot, the lava guard, the sneak held at a bridge's edge, and out of a hollow block; and no meal in a fight
// or with a hostile in reach, unless the bot is starving. And the hand: what is
// in use, for the hit in passing and the shield to ask before they take it (src/agent/hand.js).
//
// They are Mindcraft-CE's own, and on as they always were. What the module adds is where they stand: their
// handlers and listeners are the module's, and stop with it, and they learn what the hand is doing in the bands of
// the body's pipelines (ACTIVATE_ITEM, DEACTIVATE_ITEM, CONSUME, EAT) instead of replacing the bot's methods.
// A module with a shield of its own answers SHIELD_BEARER, and the arrow watch stands aside.
import { defineModule, runAlone } from '../framework/index.js';
import { startReflexes } from './reflexes.js';

export const tickReflexes = defineModule({
    name: 'tick_reflexes',
    about: 'Mindcraft-CE\'s reflexes on the physics tick: fireballs, phantoms, the shield, lava, edges, hollow blocks',
    enabled: () => true,
    setup,
});

/**
 * Sets the tick reflexes up on an agent by hand: a test, a live scene, a host of its own. The bot needs the tick
 * loop (initBot starts it, or `startTickPhase` by hand).
 * @param {object} agent
 * @param {object} [options] - the module's options, and `config`, the settings to go by
 * @returns {null} the module hands nothing out
 */
export const installTickReflexes = (agent, options) => runAlone(tickReflexes, agent, options);

function setup(ctx) {
    startReflexes(ctx, ctx.agent.bot);
    return null;
}

export default tickReflexes;
