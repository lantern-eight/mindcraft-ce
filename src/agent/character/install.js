// SPDX-License-Identifier: CC0-1.0
// The bot's character: whether it is a companion or a helper (mode.js), and from its profile who it is, how it talks and
// how much (`personality`, `speech_examples`, `chattiness`). It is told to the models that speak for the bot, and not
// to the ones that only act, whose work it says nothing about.
import { defineModule, runAlone } from '../framework/index.js';
import { INSTRUCTIONS } from '../../models/points.js';
import { ONLY_ASKED } from '../agents/points.js';
import { chattinessOf, modeOf } from './mode.js';

const SPEAKERS = new Set(['brain', 'rp', 'conversation']);
const MANNER = {
    companion: 'You are a player in this world with a life of your own, and good company to the people in it. What they ask of you comes first. '
        + 'With nothing asked, what you do is up to you. Talk as a player types in chat: short, plain and in your own voice.',
    helper: 'You are a helper. Do what players ask, at once and exactly as they said it, and start nothing of your own. '
        + 'Answer in one short, plain line. A new order replaces the one before it unless they say otherwise.',
};
const EASYGOING = 'An easygoing player who likes building, digging and seeing what is over the next hill. You would rather show a thing than talk about it, and you have opinions when asked.';
const TALK = {
    quiet: 'You talk little. Speak only when you are spoken to, when a job is done or blocked, or when someone is in danger.',
    normal: null,
    chatty: 'You like to talk. Join in with small talk when players chat near you, and say in a few words what you are up to.',
};

/** The bot's character, as a module of the agent (docs/framework.md). */
export const character = defineModule({
    name: 'character',
    about: 'Whether the bot is a companion or a helper, who it is and how it talks',
    shares: ['mode.js'],
    enabled: (config, profile) => Boolean(modeOf(config, profile) || profile?.personality || profile?.speech_examples || profile?.chattiness),
    settings: ['agent_mode', 'personality', 'speech_examples', 'chattiness'],
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. */
export const installCharacter = (agent, options) => runAlone(character, agent, options);

function setup(ctx) {
    const mode = modeOf(ctx.config, ctx.profile);
    ctx.provide(ONLY_ASKED, () => mode === 'helper');
    const { personality = '', speech_examples: examples = [] } = ctx.profile;
    if (typeof personality !== 'string') throw new Error('The profile\'s personality is a text');
    if (!Array.isArray(examples) || examples.some(line => typeof line !== 'string')) throw new Error('The profile\'s speech_examples is a list of texts');
    const who = personality.trim() || (mode === 'companion' ? EASYGOING : '');
    const told = [
        MANNER[mode],
        who && `Who you are: ${who}\nLet it show in what you say and choose, never in what you report: facts, numbers and blockers stay exact.`,
        examples.length && `How you talk, for the tone, not to repeat:\n${examples.map(line => `- "${line}"`).join('\n')}`,
        TALK[chattinessOf(ctx.config, ctx.profile)],
    ].filter(Boolean).join('\n');
    if (told) ctx.intercept(INSTRUCTIONS, 'character', (next, text, role) => next(SPEAKERS.has(role) ? `${text}\n${told}` : text, role));
}
