// SPDX-License-Identifier: CC0-1.0
// Trips, as a module of the agent (src/agent/modules.js).
import { defineModule } from '../framework/index.js';
import { installTrips } from './install.js';

export default defineModule({
    name: 'trips',
    about: 'Commands that say how a trip may get there: on foot, digging, building',
    enabled: config => config.trips === true,
    setup: ctx => installTrips(ctx.agent, { config: ctx.config, ...ctx.options }),
});
