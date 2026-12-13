// SPDX-License-Identifier: CC0-1.0
// Threat reflexes, as a module of the agent (src/agent/modules.js).
import { defineModule } from '../framework/index.js';
import { installThreatReflexes } from './install.js';

export default defineModule({
    name: 'threat_reflexes',
    about: 'Reflexes for what kills fast: creepers, lava, drowning, and the shield',
    enabled: config => config.threat_reflexes === true,
    setup: ctx => installThreatReflexes(ctx.agent, { config: ctx.config, ...ctx.options }),
});
