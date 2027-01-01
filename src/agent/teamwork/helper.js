// SPDX-License-Identifier: CC0-1.0
// The helper's end: what its lead says wakes its Brain as a player's word does, and what it says to its lead goes to it alone.
import { INSTRUCTIONS } from '../../models/points.js';
import { asksSomething } from '../bot_talk.js';
import { HAD_ALREADY } from '../addressing/points.js';
import convoManager from '../conversation.js';
import { ASKER_RESTS, SHUT_IN } from '../nights/points.js';
import { offerMessage } from '../turn/message.js';
import { isOwnPrompting, originOf } from '../turn/origin.js';
import { REPLY, TURN } from '../turn/points.js';
import { createAsking } from './asking.js';
import { keepFollowing } from './follow.js';
import { helperText, isFresh } from './lines.js';
import { isOrder, keepOrders } from './orders.js';

const SPEAKERS = new Set(['brain', 'rp']);
const LINES_KEPT = 10;
const HUSHED = 'A player told me to be quiet. I do nothing until a player speaks to me.';

/**
 * @param {object} ctx - the module's context
 * @param {object} channel - as leader.js has it, `lead`, whom the bot helps, and `whereIsLead`, what that told of itself last
 */
export function helps(ctx, { lead, say, mirror, whereIsLead }) {
    const { agent, bot } = ctx;
    const system = agent.agentSystem;
    let asked = false; // whether its lead's last line wants an answer
    let had = [];      // the last lines its lead told it

    const told = helperText(lead);
    ctx.intercept(INSTRUCTIONS, 'character', (next, text, role) => next(SPEAKERS.has(role) ? `${text}\n${told}` : text, role));

    let answering = 0; // turns at what someone said to it
    const asking = createAsking();
    ctx.intercept(TURN, 'turn', async (next, source, ...rest) => {
        if (isOwnPrompting(originOf(agent, source))) return await next(source, ...rest);
        answering++;
        asking.spokenTo();
        try { return await next(source, ...rest); } finally { answering--; }
    });
    const isAnswering = () => answering > 0;
    ctx.listen(system.events, 'directive', ({ current }) => { if (current && isAnswering()) asking.given(); });

    const tell = text => { say(lead, text).catch(error => console.warn(`Telling ${lead}:`, error.message)); mirror(lead, text); };
    const orders = keepOrders(ctx, { lead, report: tell });
    const follow = keepFollowing(ctx, { lead, whereIsLead, isAnswering });
    /** Whether it could do something and has nothing: no work under way, no goal still to come, and nobody stopped it or went to rest. */
    const isIdle = () => bot.health > 0 && !bot.isSleeping && !ctx.ask(SHUT_IN)?.() && !system.held && !agent.shut_up && !system.currentDirective && !system.commanded()
        && system.brain.goals.listGoals().every(({ status }) => status === 'completed');

    // With its lead in bed or dug in, its lead's work waits. Of a follow under way nobody but the system knows whose it is.
    ctx.provide(ASKER_RESTS, by => (by ?? (system.currentDirective ?? system.lastDirective)?.source) === lead && isFresh(whereIsLead()) && Boolean(whereIsLead().state.rests));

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
            const ordered = more?.order ?? isOrder(text, agent.name);
            if (ordered) asking.given();
            await orders.heard(text, ordered, () => agent.answerMessage(lead, text));
        },
        orders: () => orders.told(),
        follows: follow.whom,
        lost: follow.lost,
        /** What its Brain reads of this with each request. */
        lines: () => [follow.line()].filter(Boolean),
        /** To be called every few seconds: what it takes up by itself. */
        look() {
            follow.look();
            if (asking.due(isIdle() && convoManager.otherAgentInGame(lead))) tell(follow.lost() ? 'I lost sight of you, and have nothing to do.' : 'I have nothing to do.');
        },
    };
}
