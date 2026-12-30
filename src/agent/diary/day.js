// SPDX-License-Identifier: CC0-1.0
// What goes into a day of the diary, told where it happens: the jobs that ended, the goals reached, the bot's deaths, and
// what was said between it and others. Only what code saw is written down as having happened.
import { ownDeath } from '../agents/deaths.js';
import { MESSAGE, REPLY } from '../turn/points.js';
import { ME } from './book.js';
import { originOf } from '../turn/origin.js';
import { reasonOf } from '../user_messages.js';

const TRIFLE = 0.2, SMALL = 1, BIG = 3;
const TOLD_WITHIN_MS = 3000;
// What stopped a job can be a whole report: its first lines say enough.
const REASON_LENGTH = 300;
const SPEAKERS = ['player', 'bot'];

/**
 * @param {object} ctx - the module's context
 * @param {{add: (fact: {text: string, weight: number, people?: string[]}) => void, hear: (speaker: string, text: string) => void}} day
 */
export function watchDay(ctx, { add, hear }) {
    const { agent, bot } = ctx;
    const isSomeone = source => SPEAKERS.includes(originOf(agent, source));

    const events = agent.agentSystem?.events;
    if (events) {
        ctx.listen(events, 'directive', ({ previous, last }) => {
            if (!previous || last?.id !== previous.id) return;
            const asker = isSomeone(last.source) ? last.source : null;
            // A short order carried out ("come here") is nothing to remember; one that failed hardly is.
            const isShort = !!last.steps;
            const about = { weight: isShort ? TRIFLE : SMALL, people: asker ? [asker] : [] };
            const forWhom = asker ? ` for ${asker}` : '';
            if (last.outcome === 'done' && !isShort) add({ ...about, text: `You finished${forWhom}: ${last.objective}` });
            if (last.outcome === 'blocked') {
                const why = reasonOf(last).replace(/\s+/g, ' ').trim().slice(0, REASON_LENGTH);
                add({ ...about, text: `You could not finish${forWhom}: ${last.objective}${why ? ` (${why})` : ''}` });
            }
        });
        ctx.listen(events, 'goal', ({ op, name, verified }) => {
            if (op === 'complete' && verified !== false) add({ text: `You reached your goal: ${name}`, weight: BIG });
        });
    }
    // A server can keep deaths quiet: one it has said nothing of after a moment is written down without its words.
    // Java Edition says it after the death, Bedrock Edition before.
    let untold = null, toldAt = -Infinity;
    ctx.listen(bot, 'death', () => {
        if (Date.now() - toldAt < TOLD_WITHIN_MS) return;
        untold ??= ctx.after(TOLD_WITHIN_MS, () => { untold = null; add({ text: 'You died', weight: BIG }); });
    });
    ctx.listen(bot, 'messagestr', (text, _position, message) => {
        const words = ownDeath(agent, text, message);
        if (!words) return;
        clearTimeout(untold);
        untold = null;
        toldAt = Date.now();
        add({ text: `You died: "${words}"`, weight: BIG });
    });
    ctx.observe(MESSAGE, ({ args: [source, text] }) => { if (isSomeone(source)) hear(source, text); });
    ctx.observe(REPLY, ({ outcome, args: [to, text], result }) => { if (outcome === 'done' && result && isSomeone(to)) hear(ME, text); });
}
