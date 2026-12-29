// SPDX-License-Identifier: CC0-1.0
// A companion's own time between its goals: after a good stretch of work it is given one turn at something it likes, and
// then goes back. It is told so as a job ends, in the same request that tells the Brain how the job went, so it costs
// none of its own. What a person asked for comes first: nothing of this while one waits for it.
import { MESSAGE } from '../turn/points.js';
import { isPerson, originOf } from '../turn/origin.js';
import { isHostile } from '../library/mobs.js';
import { getNearestEntityWhere } from '../library/world.js';
import { EVENING, NIGHT_ENDS, timeOfDay } from '../library/night.js';

const MINUTE = 60_000, LOOK_EVERY_MS = 5000;
const SPOKEN_LATELY_MS = 10 * MINUTE; // someone who said something so lately may be waiting for what comes of it
const PAGE_WAITS_MS = 60 * MINUTE;    // and the page's user, who can't be seen to be there or gone, for so long
const TAKEN_WITHIN_MS = MINUTE;       // a job begun so soon after the turn was given is the one it was used for
const TURN_MS = 10 * MINUTE;          // and gets this long before the bot is reminded of its goals
const WELL = 14;                      // health and food, of 20

/**
 * @param {object} ctx - the module's context
 * @param {{minutes: number, ideas: () => string[]}} options - how long a stretch of work is; and a few things the bot likes
 */
export function watchOwnTime(ctx, { minutes, ideas }) {
    if (!(minutes > 0)) return;
    const { agent, bot } = ctx, system = agent.agentSystem;
    let worked = 0, spokeAt = -Infinity, pageSpokeAt = -Infinity;
    let given = null; // the turn: { at, job, reminded }, `job` once one was begun

    /** Whether somebody who asked for one of the open goals is there to wait for it. */
    const isWaitedFor = () => system.brain.goals.active().some(({ asker }) => asker && (bot.players?.[asker] || (originOf(agent, asker) === 'admin' && Date.now() - pageSpokeAt < PAGE_WAITS_MS)));
    const isDay = () => { const time = timeOfDay(bot); return time === null || time < EVENING || time >= NIGHT_ENDS; };
    const isWell = () => (bot.health ?? 20) >= WELL && (bot.food ?? 20) >= WELL && !getNearestEntityWhere(bot, isHostile, 16);

    ctx.observe(MESSAGE, ({ args: [source] }) => {
        const origin = originOf(agent, source);
        if (isPerson(origin)) spokeAt = Date.now();
        if (origin === 'admin') pageSpokeAt = Date.now();
    });
    ctx.every(LOOK_EVERY_MS, () => {
        const job = system.currentDirective;
        if (!job) return;
        if (!given) { worked += LOOK_EVERY_MS; return; }
        if (given.job !== job.id || given.reminded || Date.now() - job.startedAt < TURN_MS) return;
        given.reminded = true;
        system.wake('system', 'You have had some time of your own now. Bring what you are at to an end, and go back to your goals.', { kind: 'own_time' });
    });
    ctx.listen(system.events, 'directive', ({ previous, current, last }) => {
        if (current) {
            if (given && !given.job && Date.now() - given.at < TAKEN_WITHIN_MS) given.job = current.id;
            else if (given && given.job !== current.id) given = null; // it passed the turn by, or was called to something else
            return;
        }
        if (!previous || last?.id !== previous.id) return; // stopped, or making room for another
        if (given?.job === previous.id) {
            given = null;
            system.wake('system', 'If that was your own time, it is over: go on with your goals.', { kind: 'own_time' });
            return;
        }
        if (isPerson(originOf(agent, previous.source))) return; // whatever comes next is still for them
        if (worked < minutes * MINUTE || system.held || !system.deaths.alive || !system.brain.goals.active().length) return;
        if (Date.now() - spokeAt < SPOKEN_LATELY_MS || isWaitedFor() || !isDay() || !isWell()) return;
        worked = 0;
        given = { at: Date.now(), job: null, reminded: false };
        system.wake('system', `You have worked for a good while, and nobody waits for you, so see first to what the last job leaves to do or say, and then have one turn at something for yourself, before you go on with your goals. Whatever fits you, such as:\n${ideas().map(line => `- ${line}`).join('\n')}\nKeep it to one job of about ten minutes, near here. Your goals stay as they are.`, { kind: 'own_time' });
    });
}
