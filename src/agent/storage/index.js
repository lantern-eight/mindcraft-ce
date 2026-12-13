// SPDX-License-Identifier: CC0-1.0
// Chest sorting, as a module of the agent (src/agent/modules.js).
import { defineModule } from '../framework/index.js';
import { installStorage } from './install.js';

export default defineModule({
    name: 'chest_sorting',
    about: 'Puts things away in chests by kind, and remembers whose each chest is',
    enabled: config => config.chest_sorting === true,
    setup: ctx => installStorage(ctx.agent, { config: ctx.config, ...ctx.options }),
});
