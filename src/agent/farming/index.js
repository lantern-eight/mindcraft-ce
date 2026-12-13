// SPDX-License-Identifier: CC0-1.0
// Farming, as a module of the agent (src/agent/modules.js).
import { defineModule } from '../framework/index.js';
import { installFarming } from './install.js';

export default defineModule({
    name: 'farming',
    about: 'Tends fields: tills, plants, waters and harvests',
    enabled: config => config.farming === true,
    setup: ctx => installFarming(ctx.agent, { config: ctx.config, ...ctx.options }),
});
