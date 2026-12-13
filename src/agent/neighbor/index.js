// SPDX-License-Identifier: CC0-1.0
// Good-neighbor rules, as a module of the agent (src/agent/modules.js).
import { defineModule } from '../framework/index.js';
import { installGoodNeighbor } from './install.js';
import { goodNeighborRules } from './rules.js';

export default defineModule({
    name: 'good_neighbor',
    about: 'The bot does not break what other players built',
    enabled: config => goodNeighborRules(config).protect_builds === true,
    setup: ctx => installGoodNeighbor(ctx.agent, { config: ctx.config, ...ctx.options }),
});
