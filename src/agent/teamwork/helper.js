// SPDX-License-Identifier: CC0-1.0
// The helper's end: what its lead says wakes its Brain as a player's word does, and what it says to its lead goes to it alone.
import { INSTRUCTIONS } from '../../models/points.js';
import { asksSomething } from '../bot_talk.js';
import { HAD_ALREADY } from '../addressing/points.js';
import convoManager from '../conversation.js';
import { offerMessage } from '../turn/message.js';
import { REPLY } from '../turn/points.js';
import { keepFollowing } from './follow.js';
import { helperText } from './lines.js';
import { isOrder, keepOrders } from './orders.js';

const SPEAKERS = new Set(['brain', 'rp']);
const LINES_KEPT = 10;
const HUSHED = 'A player told me to be quiet. I do nothing until a player speaks to me.';

/**
 * @param {object} ctx - the module's context
 * @param {object} channel - as leader.js has it, `lead`, whom the bot helps, and `whereIsLead`, what that told of itself last
 */
export function helps(ctx, { lead, say, mirror, whereIsLead }) {
    const { agent } = ctx;
    let asked = false; // whether its lead's last line wants an answer
    let had = [];      // the last lines its lead told it

    const told = helperText(lead);
    ctx.intercept(INSTRUCTIONS, 'character', (next, text, role) => next(SPEAKERS.has(role) ? `${text}\n${told}` : text, role));

    const orders = keepOrders(ctx, { lead, report: text => { say(lead, text).catch(error => console.warn(`Telling ${lead}:`, error.message)); mirror(lead, text); } });

    const follow = keepFollowing(ctx, { lead, whereIsLead });

    // What it says while nobody spoke to it is for its lead too.
    ctx.intercept(REPLY, 'words', async (next, to, text) => {
        if (![lead, 'system', agent.name].includes(to) || convoManager.inConversation() || !convoManager.otherAgentInGame(lead)) return await next(to, text);
        if (agent.shut_up || !(asked || convoManager.talk.isNews(text))) return null;
        try { await say(lead, text); } catch (error) { console.warn(`Telling ${lead}:`, error.message); return await next(to, text); }
        asked = false;
        convoManager.talk.say(text);
        mirror(lead, text);
        return 'bot';
    });

    // A long line comes into the chat in pieces.
    ctx.provide(HAD_ALREADY, (speaker, text) => speaker === lead && had.some(line => line.includes(text)));

    return {
        /** Its lead says something to it. */
        async hear(text, more) {
            had = [...had, text].slice(-LINES_KEPT);
            if (agent.shut_up) { await say(lead, HUSHED); return; }
            if (await offerMessage(agent, lead, text)) return;
            asked = asksSomething(text);
            agent.storeMessage(lead, text);
            await orders.heard(text, more?.order ?? isOrder(text, agent.name), () => agent.answerMessage(lead, text));
        },
        orders: () => orders.told(),
        follows: follow.whom,
        lost: follow.lost,
        /** What its Brain reads of this with each request. */
        lines: () => [follow.line()].filter(Boolean),
        /** To be called every few seconds: what it takes up by itself. */
        look: () => follow.look(),
    };
}
