// SPDX-License-Identifier: CC0-1.0
// Who a line of open chat is for (listener.js), as a module of the agent. What is for the bot comes in as a message.
// What is not is kept a while as overheard, so the bot knows what is being talked about without being asked. When it can't
// be told, a bot that likes to talk is asked with the doubt told, and one that talks little stays out of it.
import { defineModule, runAlone } from '../framework/index.js';
import { talksLittle } from '../character/mode.js';
import { getPlayerEntity } from '../library/world.js';
import { SITUATION } from '../../models/points.js';
import { MESSAGE, OPEN_CHAT, REPLY, TURN } from '../turn/points.js';
import { isOwnPrompting, originOf } from '../turn/origin.js';
import { serverProxy } from '../mindserver_proxy.js';
import { createListener } from './listener.js';
import { HAD_ALREADY, NEARNESS } from './points.js';

const OVERHEARD_KEPT = 6, OVERHEARD_FOR_MS = 5 * 60_000, LINE_LENGTH = 200, DOUBT_FOR_MS = 60_000;
const TOLD = new Set(['brain', 'conversation']); // the roles that take part in the talk

/** Who a line of open chat is for, as a module of the agent (docs/framework.md). */
export const addressing = defineModule({
    name: 'addressing',
    about: 'Tells what in open chat is for the bot, with several players or bots about',
    enabled: config => config.addressing === true,
    settings: ['addressing'],
    shares: ['names.js'],
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. */
export const installAddressing = (agent, options) => runAlone(addressing, agent, options);

function setup(ctx) {
    const { agent, bot, config, profile } = ctx;
    const placeOf = name => (name === agent.name ? bot.entity : getPlayerEntity(bot, name))?.position ?? null;
    const hears = speaker => speaker !== agent.name && (!config.only_chat_with?.length || config.only_chat_with.includes(speaker));
    const listener = createListener({
        me: agent.name,
        online: () => Object.values(bot.players ?? {}).map(player => player.username),
        isBot: name => originOf(agent, name) === 'bot',
        apart: (a, b) => { const [from, to] = [placeOf(a), placeOf(b)]; return from && to ? from.distanceTo(to) : null; },
        howNear: name => serverProxy.howNear(name),
    });
    let overheard = [];   // { speaker, text, at }, the latest last
    const taken = new Map(); // speaker -> how many of their lines of open chat are for the bot and have yet to come in as messages
    let doubt = null;     // the last message, when it may be for someone else: { speaker, text, why, at }
    let before = Promise.resolve(); // the line that came in last: whom the next is for turns on it

    async function isForMe(speaker, text) {
        const { for: whom, why } = await listener.judge(speaker, text);
        if (whom === 'other' || (whom === 'maybe' && talksLittle(config, profile))) {
            overheard = [...overheard, { speaker, text: text.slice(0, LINE_LENGTH), at: Date.now() }].slice(-OVERHEARD_KEPT);
            return false;
        }
        taken.set(speaker, (taken.get(speaker) ?? 0) + 1);
        doubt = whom === 'maybe' ? { speaker, text, why, at: Date.now() } : null;
        return true;
    }
    /** What another bot said to this one and shows in chat as well (`chat_bot_messages`), or what the bot was told besides. */
    const isForMeElsewhere = (speaker, text) => originOf(agent, speaker) === 'bot' && (text.startsWith(`(To ${agent.name}) `) || ctx.ask(HAD_ALREADY)?.(speaker, text) === true);

    ctx.provide(OPEN_CHAT, (speaker, text) => {
        const verdict = before.then(() => hears(speaker) && isForMe(speaker, text));
        before = verdict.catch(() => {}); // told to whoever asked
        return verdict;
    });
    ctx.provide(NEARNESS, speaker => (hears(speaker) ? listener.nearnessOf(speaker) : null));

    // What comes in from a player without having been open chat was whispered, for the bot alone. The words don't tell:
    // a message comes in translated.
    ctx.observe(MESSAGE, ({ args: [source] }) => {
        const open = taken.get(source) ?? 0;
        if (open > 1) taken.set(source, open - 1); else taken.delete(source);
        if (open || originOf(agent, source) !== 'player') return;
        listener.talkedWith(source);
        if (doubt?.speaker === source) doubt = null;
    });
    ctx.observe(REPLY, ({ outcome, args: [to], result }) => {
        if (outcome !== 'done' || result !== 'chat' || originOf(agent, to) !== 'player') return;
        listener.answered(to);
        if (doubt?.speaker === to) doubt = null;
    });
    // The doubt is about one message, and is over with the turn that weighed it, whether or not it was answered.
    ctx.intercept(TURN, 'turn', async (next, source, ...rest) => {
        const weighed = isOwnPrompting(originOf(agent, source)) ? null : doubt;
        try { return await next(source, ...rest); }
        finally { if (weighed && doubt === weighed) doubt = null; }
    });

    ctx.intercept(SITUATION, 'memory', (next, role) => {
        const lines = next(role);
        if (!TOLD.has(role)) return lines;
        const recent = overheard.filter(({ speaker, text, at }) => Date.now() - at < OVERHEARD_FOR_MS && !isForMeElsewhere(speaker, text));
        return [...lines,
            ...(recent.length ? [`Chat you overheard, none of it said to you:\n${recent.map(({ speaker, text }) => `${speaker}: "${text}"`).join('\n')}`] : []),
            ...(doubt && Date.now() - doubt.at < DOUBT_FOR_MS ? [`${doubt.why}, so "${doubt.text}" may not be for you. Answer if it is, or if you have something worth adding; otherwise stay out of it and say nothing.`] : [])];
    });
}
