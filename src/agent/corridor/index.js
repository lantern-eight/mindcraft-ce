// SPDX-License-Identifier: CC0-1.0
// Routing, as a module of the agent (src/agent/modules.js).
import { defineModule } from '../framework/index.js';
import { installRouting } from './install.js';

export default defineModule({
    name: 'routing',
    about: 'Long walks routed over the map, and over corridors of ground the bot knows when fair play is off',
    setup: ctx => installRouting(ctx.agent, { config: ctx.config, ...ctx.options }),
});
