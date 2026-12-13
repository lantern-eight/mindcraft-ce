// SPDX-License-Identifier: CC0-1.0
// Tool care, as a module of the agent (src/agent/modules.js).
import { defineModule } from '../framework/index.js';
import { installToolCare } from './install.js';

export default defineModule({
    name: 'tool_care',
    about: 'A walk digs with a plain tool before an enchanted one, and never with the last uses of a tool',
    enabled: config => config.tool_care === true,
    setup: ctx => installToolCare(ctx.agent, { config: ctx.config, ...ctx.options }),
});
