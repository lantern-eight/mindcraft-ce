// SPDX-License-Identifier: CC0-1.0
// Who a line of open chat is for (listener.js), as a module of the agent. What is for the bot comes in as a message.
// What is not is kept a while as overheard, so the bot knows what is being talked about without being asked. When it can't
// be told, a bot that likes to talk is asked with the doubt told, and one that talks little stays out of it.
import { defineModule, runAlone } from '../framework/index.js';
import { talksLittle } from '../character/mode.js';
import { getPlayerEntity } from '../library/world.js';
import { SITUATION } from '../../models/points.js';
import { MESSAGE, OPEN_CHAT, REPLY } from '../turn/points.js';
import { originOf } from '../turn/origin.js';
import { createListener } from './listener.js';

const OVERHEARD_KEPT = 6, OVERHEARD_FOR_MS = 5 * 60_000, LINE_LENGTH = 200;
const TOLD = new Set(['brain', 'conversation']); // the roles that take part in the talk

/** Who a line of open chat is for, as a module of the agent (docs/framework.md). */
export const addressing = defineModule({
    name: 'addressing',
    about: 'Tells what in open chat is for the bot, with several players or bots about',
    enabled: config => config.addressing === true,
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. */
export const installAddressing = (agent, options) => runAlone(addressing, agent, options);

function setup(ctx) {
    const { agent, bot, config, profile } = ctx;
    const whitelist = config.only_chat_with ?? [];
    const placeOf = name => (name === agent.name ? bot.entity : getPlayerEntity(bot, name))?.position ?? null;
    const listener = createListener({
        me: agent.name,
        online: () => Object.values(bot.players ?? {}).map(player => player.username),
        isBot: name => originOf(agent, name) === 'bot',
        apart: (a, b) => { const [from, to] = [placeOf(a), placeOf(b)]; return from && to ? from.distanceTo(to) : null; },
    });
    let overheard = [];   // { speaker, text, at }, the latest last
    let doubt = null;     // the last message, when it may be for someone else: { speaker, text, why }

    ctx.provide(OPEN_CHAT, (speaker, text) => {
        if (speaker === agent.name || (whitelist.length && !whitelist.includes(speaker))) return false;
        const { for: whom, why } = listener.judge(speaker, text);
        const unsure = whom === 'maybe' && !text.trim().startsWith('!');
        if (whom === 'other' || (unsure && talksLittle(config, profile))) {
            overheard = [...overheard, { speaker, text: text.slice(0, LINE_LENGTH), at: Date.now() }].slice(-OVERHEARD_KEPT);
            return false;
        }
        doubt = unsure ? { speaker, text, why } : null;
        return true;
    });

    // A whisper is for the bot alone, and whoever it answers is talking with it.
    ctx.observe(MESSAGE, ({ args: [source, text] }) => {
        if (originOf(agent, source) === 'player' && doubt?.text !== text) listener.talkedWith(source);
    });
    ctx.observe(REPLY, ({ outcome, args: [to], result }) => {
        if (outcome !== 'done' || result !== 'chat' || originOf(agent, to) !== 'player') return;
        listener.talkedWith(to);
        if (doubt?.speaker === to) doubt = null;
    });

    ctx.intercept(SITUATION, 'memory', (next, role) => {
        const lines = next(role);
        if (!TOLD.has(role)) return lines;
        const recent = overheard.filter(({ at }) => Date.now() - at < OVERHEARD_FOR_MS);
        return [...lines,
            ...(recent.length ? [`Chat you overheard, none of it said to you:\n${recent.map(({ speaker, text }) => `${speaker}: "${text}"`).join('\n')}`] : []),
            ...(doubt ? [`${doubt.why}, so "${doubt.text}" may not be for you. Answer if it is, or if you have something worth adding; otherwise stay out of it and say nothing.`] : [])];
    });
}
