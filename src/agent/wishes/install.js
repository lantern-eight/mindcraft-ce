// SPDX-License-Identifier: CC0-1.0
// What a companion does with free time, as a module of the agent. When nobody has asked anything of it for a while and no
// goal is open, its Brain is given a few ideas (ideas.js) and picks one, or lets the moment pass. The wait doubles
// while nothing comes of it, so a bot that is content costs little, and starts over when it acts or someone speaks. One
// that is busy with goals of its own gets a turn at something it likes after a good stretch of work (own_time.js).
import { ask, defineModule, runAlone } from '../framework/index.js';
import { WAKES } from '../agents/points.js';
import { isCompanion } from '../character/mode.js';
import { DIARY } from '../diary/points.js';
import { MESSAGE } from '../turn/points.js';
import { isOwnPrompting, onlyBotsPlay, originOf } from '../turn/origin.js';
import { readLikes } from '../../utils/likes.js';
import { company, diaryIdea, someIdeas } from './ideas.js';
import { watchOwnTime } from './own_time.js';

const MINUTE = 60_000;
const LOOK_EVERY_MS = 5000, IDEAS_AT_ONCE = 4, IDEA_GIVEN_TIMES = 2;
/** How long the bot waits, by its profile's `initiative`: at first, at most, and at least while no player is on the server. */
const WAITS = {
    low: { first: 5 * MINUTE, longest: 60 * MINUTE, alone: Infinity },
    normal: { first: 2 * MINUTE, longest: 20 * MINUTE, alone: 30 * MINUTE },
    high: { first: MINUTE * 0.75, longest: 10 * MINUTE, alone: 10 * MINUTE },
};

/** What a companion does with free time, as a module of the agent (docs/framework.md). */
export const wishes = defineModule({
    name: 'wishes',
    about: 'Gives a companion ideas for its free time, and some of its own between its goals',
    enabled: (config, profile) => config.wishes === true && isCompanion(config, profile),
    settings: ['wishes', 'initiative', 'own_time_minutes'],
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. */
export const installWishes = (agent, options) => runAlone(wishes, agent, options);

function setup(ctx) {
    const { agent, bot, profile } = ctx;
    const system = agent.agentSystem;
    const waits = WAITS[profile.initiative ?? 'normal'];
    if (!waits) throw new Error(`The profile's initiative is one of ${Object.keys(WAITS).join(', ')}, not ${JSON.stringify(profile.initiative)}`);
    const likes = readLikes(profile.likes);
    if (!system || !agent.prompter?.use_brain) return; // it is the Brain that has ideas

    let freeSince = null, passed = 0; // since when nothing is asked of the bot, and how many moments it let pass
    const given = new Map();          // which ideas it was given when (ideas.js)
    const offers = new Map();         // an idea from the diary -> how often it was given
    const startOver = () => { freeSince = null; passed = 0; };

    const waitNow = () => Math.max(Math.min(waits.first * 2 ** passed, waits.longest), onlyBotsPlay(agent) ? waits.alone : 0);

    ctx.register(WAKES, { name: 'wish', when: () => (waitNow() < Infinity ? 'you have been idle for a while' : null) });
    ctx.observe(MESSAGE, ({ args: [source] }) => { if (!isOwnPrompting(originOf(agent, source))) startOver(); });
    ctx.listen(system.events, 'directive', ({ current }) => { if (current) startOver(); });
    ctx.every(LOOK_EVERY_MS, () => {
        if (!system.isFree() || system.brain.goals.active().length) { freeSince = null; return; }
        freeSince ??= Date.now();
        // A fight or an item picked up in between takes none of the free time, and is only let finish.
        if (Date.now() - freeSince < waitNow() || !agent.isIdle()) return;
        freeSince = null;
        passed++;
        system.wake('system', wishText(), { kind: 'wish' });
    });

    function wishText() {
        const idea = diaryIdea(agent), { players, bots } = company(agent);
        const ideas = someIdeas({ agent, players, bots, idea }, given, IDEAS_AT_ONCE, { likes });
        noteDiary(idea, ideas);
        return ['Nobody has asked anything of you and no job is under way, so the time is your own. If something in how things stand needs seeing to, see to that first. If not, some things you might like:',
            ...ideas.map(line => `- ${line}`),
            `Start one with directTask, make it a goal if it is a big one, or say something if you have something to say. If nothing appeals to you, wait.${players.length ? ` Stay near ${players[0]} unless you say where you are going.` : ''}`].join('\n');
    }

    /** An idea from the diary is given twice, and then let go. */
    function noteDiary(idea, ideas) {
        if (!idea || !ideas.some(line => line.includes(idea))) return;
        offers.set(idea, (offers.get(idea) ?? 0) + 1);
        if (offers.get(idea) >= IDEA_GIVEN_TIMES) ask(agent, DIARY)?.dropIdea(idea);
    }

    watchOwnTime(ctx, { minutes: ctx.config.own_time_minutes ?? 0, ideas() {
        const idea = diaryIdea(agent), ideas = someIdeas({ agent, players: [], bots: [], idea }, given, IDEAS_AT_ONCE, { likes, ownOnly: true });
        noteDiary(idea, ideas);
        return ideas;
    } });
}
