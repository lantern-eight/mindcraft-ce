// SPDX-License-Identifier: CC0-1.0
// Smelting, as a module of the agent (src/agent/modules.js).
import { defineModule } from '../framework/index.js';
import { installSmelting } from './install.js';

export default defineModule({
    name: 'smelting',
    about: 'Loads a furnace, leaves, and comes back when it is done',
    enabled: config => config.smelting === true,
    setup: ctx => installSmelting(ctx.agent, { config: ctx.config, ...ctx.options }),
});
