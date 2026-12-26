// SPDX-License-Identifier: CC0-1.0
// The short tool list, as a module of the agent (docs/framework.md): a job is offered a few tools and a way to find the
// rest, in place of all of them (docs/short-tool-list.md). It is behind its own setting, `short_tool_list`.
import { defineModule } from '../framework/index.js';
import { TOOL_OFFER } from '../commands/points.js';
import { ShortToolList } from './short_list.js';

export default defineModule({
    name: 'short_tool_list',
    about: 'A job is offered a few tools and a way to find the others',
    enabled: (config, profile) => (profile?.short_tool_list ?? config.short_tool_list) === true,
    settings: ['short_tool_list'],
    setup(ctx) { ctx.provide(TOOL_OFFER, available => new ShortToolList(available)); },
});
