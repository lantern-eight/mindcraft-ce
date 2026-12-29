// SPDX-License-Identifier: CC0-1.0
// Looking up old talk, as a module of the agent. A conversation is summed up as it grows, and what the summary leaves out
// is gone for the model, though every word is in the bot's histories; this lets it look there (docs/past-talk.md).
import { defineModule, runAlone } from '../framework/index.js';
import { COMMANDS } from '../commands/points.js';
import { pastTalk, pastTalkCommand } from './commands.js';
import { talkReader } from './talk.js';

/** Looking up old talk, as a module of the agent (docs/framework.md). */
export const pastTalkModule = defineModule({
    name: 'past_talk',
    about: 'Looks up what was said before, in the bot\'s saved conversations',
    enabled: config => config.past_talk === true,
    settings: ['past_talk'],
    setup,
});

/** Sets it up on an agent by hand, as a test does. */
export const installPastTalk = (agent, options) => runAlone(pastTalkModule, agent, options);

/** @param {object} ctx - the module's context. Its options: `folder`, where the histories are */
function setup(ctx) {
    const answer = pastTalk(talkReader(ctx.options.folder ?? `./bots/${ctx.agent.name}/histories`));
    ctx.register(COMMANDS, pastTalkCommand(answer));
    return { answer };
}
