// SPDX-License-Identifier: CC0-1.0
// Standing up for the people around, as a module of the agent (docs/companions.md): a companion or a helper that sees a mob go
// for a player takes it on, where otherwise it fights only what has come for itself.
//
// It starts no fight of its own. It says whom a mob is after (AFTER_WHOM, worked out in after_whom.js), and the fight of the
// threat reflexes takes that in with its own rules: what its gear takes on, its health, its standing orders, and whom good
// neighbor leaves alone.
import { defineModule, runAlone } from '../framework/index.js';
import { modeOf } from '../character/mode.js';
import { AFTER_WHOM } from '../tick/points.js';
import { createAfterWhom } from './after_whom.js';

export const defendFriends = defineModule({
    name: 'defend_friends',
    about: 'A companion or a helper takes on a mob that goes for a player it can see',
    enabled: (config, profile) => config.defend_friends === true && modeOf(config, profile) !== null,
    settings: ['defend_friends'],
    setup,
});

/** Sets it up on an agent by hand (a test, a live scene). Answers null when the settings leave it off. */
export const installDefendFriends = (agent, options) => runAlone(defendFriends, agent, options);

export default defendFriends;

function setup(ctx) {
    const { bot } = ctx;
    const afterWhom = createAfterWhom(bot);
    ctx.provide(AFTER_WHOM, { of: afterWhom.of, forBot: afterWhom.forBot });
    ctx.listen(bot, 'entityHurt', afterWhom.hurt);
    ctx.listen(bot, 'entitySwingArm', afterWhom.swung);
    ctx.listen(bot, 'entityGone', afterWhom.gone);
    ctx.listen(bot, 'respawn', afterWhom.clear);
    return { ...afterWhom, stop: ctx.stop };
}
