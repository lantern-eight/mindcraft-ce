// SPDX-License-Identifier: CC0-1.0
// Exploring, as a module of the agent (src/agent/modules.js).
import { defineModule } from '../framework/index.js';
import { installExplore } from './install.js';

export default defineModule({
    name: 'explore',
    about: 'Walks out to find what the bot has not seen',
    enabled: config => config.explore === true,
    setup: ctx => installExplore(ctx.agent, { config: ctx.config, ...ctx.options }),
});
