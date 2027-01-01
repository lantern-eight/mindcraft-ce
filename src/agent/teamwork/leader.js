// SPDX-License-Identifier: CC0-1.0
// The lead's end: whose lead this bot is, the tool its Brain tells a helper something with, and what a helper says to it.
// A line in open chat that calls a helper by name, or everyone, goes to it as well.
import { BRAIN_TOOLS } from '../agents/points.js';
import { calledIn } from '../addressing/names.js';
import { saysTheSame } from '../bot_talk.js';
import convoManager from '../conversation.js';
import { REPLY } from '../turn/points.js';
import { forHowLong } from './lines.js';

const KEPT_MS = 10 * 60_000; // a helper that restarts is still one: the tools stay as they are, and with them what a provider keeps of the prompt
const SAME_MS = 60_000;      // told with the tool and said in chat as well, or the other way round, a thing is told once

/**
 * @param {object} ctx - the module's context
 * @param {object} channel
 * @param {(to: string, text: string, more?: object) => Promise<object>} channel.say - to one bot of the team; rejects when it is not told
 * @param {(to: string, text: string) => void} channel.mirror - shows in open chat what was said to a bot, when that is wanted
 */
export function leads(ctx, { say, mirror }) {
    const { agent, bot } = ctx;
    const helpers = new Map(); // name -> { state, at }: how it is, as it told it, and when
    const told = new Map();    // name -> what it was told last: { text, at }

    const names = () => [...helpers].filter(([, { at }]) => Date.now() - at < KEPT_MS).map(([name]) => name);
    const without = (text, name) => text.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_])`, 'giu'), '');
    const toldBefore = (name, text) => {
        const last = told.get(name);
        return last && Date.now() - last.at < SAME_MS && saysTheSame(without(last.text, name), without(text, name)) ? last : null;
    };
    async function tell(name, text, more = null) {
        const before = told.get(name);
        told.set(name, { text, at: Date.now() }); // at once: the same may be said in chat while this is on its way
        try { await say(name, text, more); } catch (error) { told.set(name, before); throw error; }
        convoManager.talk.say(text);
    }

    const tool = () => ({
        name: 'tell',
        description: 'Tell your helper something: what it should do, or anything it should know. It reads it at once, and only it does. What it answers comes to you as a note, with the next thing you are told.',
        properties: { to: { type: 'string', enum: names() }, message: { type: 'string' },
            order: { type: 'boolean', description: 'Whether it is something to do. An order is a goal of your helper\'s until it is done or given up, and you are told which.' } },
        required: ['to', 'message'],
        ends: true,
        covers: (name, { player_name }) => name === 'startConversation' && names().includes(player_name),
        async perform(_agent, { to, message, order = null }) {
            if (!names().includes(to)) throw new Error(`${to} is no helper of yours. You have: ${names().join(', ')}`);
            const text = message.trim();
            if (!text) throw new Error('tell needs a message');
            const before = toldBefore(to, text);
            if (before) return `Not sent: ${to} had this from you ${forHowLong(Date.now() - before.at)} ago.`;
            await tell(to, text, { order });
            await agent.history.add(agent.name, `(To ${to}) ${text}`);
            mirror(to, text);
            return `${to} has it.`;
        },
    });
    ctx.register(BRAIN_TOOLS, { name: 'teamwork', tools: () => (names().length ? [tool()] : []) });

    // What is said in open chat is heard by all, and a helper listens when it is called.
    ctx.observe(REPLY, ({ outcome, args: [, text], result }) => {
        if (outcome !== 'done' || result !== 'chat' || text.startsWith('(To ') || !names().length) return;
        const all = [...new Set([...names(), ...Object.keys(bot.players ?? {})])].filter(name => name !== agent.name);
        const lines = text.split(/(?<=[.!?])\s+/).map(line => calledIn(line, all));
        for (const name of names()) {
            if (!lines.some(({ called, everyone }) => everyone || called.includes(name)) || !convoManager.otherAgentInGame(name) || toldBefore(name, text)) continue;
            tell(name, text).catch(error => console.warn(`Telling ${name}:`, error.message));
        }
    });

    return {
        hasHelpers: () => names().length > 0,
        /** Each helper by name, with how it is. */
        helpers: () => names().map(name => [name, helpers.get(name)]),
        /** How another bot is, as it told it, and whether it is a helper of this one's. */
        hearOf(name, isMine, state) { if (isMine) helpers.set(name, { state, at: Date.now() }); else helpers.delete(name); },
        /** A helper says something: noted for the Brain to read, and no model is asked. */
        async hear(name, text) { if (helpers.has(name)) await agent.agentSystem.recordWorldEvent(`${name} told you: "${text}"`); },
    };
}
