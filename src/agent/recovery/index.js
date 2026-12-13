// SPDX-License-Identifier: CC0-1.0
// Stuck recovery, as a module of the agent (src/agent/modules.js).
import { defineModule } from '../framework/index.js';
import { installStuckRecovery } from './install.js';

export default defineModule({
    name: 'stuck_recovery',
    about: 'What a walk tries when it is stuck or shut in',
    enabled: config => config.stuck_recovery === true,
    setup: ctx => installStuckRecovery(ctx.agent, { config: ctx.config, ...ctx.options }),
});
