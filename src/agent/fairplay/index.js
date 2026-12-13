// SPDX-License-Identifier: CC0-1.0
// Fair play, as a module of the agent (src/agent/modules.js).
import { defineModule } from '../framework/index.js';
import { installFairPlay } from './install.js';
import { resolvePolicy } from './policy.js';

export default defineModule({
    name: 'fair_play',
    about: 'The bot plays by the rules a player has: it knows only what it has seen, and reaches, turns and digs as a player can',
    enabled: (config, profile) => resolvePolicy({ ...config, ...profile }).mode !== 'off',
    setup: ctx => installFairPlay(ctx.agent, { config: ctx.config, ...ctx.options }),
});
