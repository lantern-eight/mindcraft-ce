// SPDX-License-Identifier: CC0-1.0
// The people the bot knows, as a module of the agent: a companion meets people, remembers what they did for it or to it,
// and whoever talks or decides for it is told of the ones who are here. The book is book.js, what someone is to the bot
// standing.js, and what they do is seen by deeds.js.
import path from 'node:path';
import { defineModule, runAlone } from '../framework/index.js';
import { ownDeath } from '../agents/deaths.js';
import { offerToDecider } from '../agents/mind_tool.js';
import { isCompanion } from '../character/mode.js';
import { getNearbyPlayers } from '../library/world.js';
import { INSTRUCTIONS, SITUATION } from '../../models/points.js';
import { MESSAGE } from '../turn/points.js';
import { originOf } from '../turn/origin.js';
import { nameAtStart } from '../../utils/names.js';
import { createPeople } from './book.js';
import { watchDeeds } from './deeds.js';
import { PEOPLE } from './points.js';

const LOOK_EVERY_MS = 10_000, SAVE_EVERY_MS = 60_000;
const NEAR = 24, HERE_FOR_MS = 10 * 60_000, TOLD_AT_ONCE = 5;
const SPEAKERS = new Set(['brain', 'conversation', 'rp']);
const RULE = 'You know people, and it shows in how you talk to them and what you choose to do for them. It never changes what may be taken, broken or entered.';

/** The people the bot knows, as a module of the agent (docs/framework.md). */
export const people = defineModule({
    name: 'people',
    about: 'Whom a companion knows, what they did for it or to it, and what they are to it',
    enabled: (config, profile) => config.people === true && isCompanion(config, profile),
    settings: ['people'],
    shares: ['deed_words.js'], // how the diary counts and tells the same deeds
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. Its option: `dir`, in place of the bot's folder. */
export const installPeople = (agent, options) => runAlone(people, agent, options);

function setup(ctx) {
    const { agent, bot } = ctx;
    const book = createPeople({ file: path.join(ctx.options.dir ?? `./bots/${agent.name}`, 'people.json') });
    ctx.provide(PEOPLE, book);
    const here = new Map(); // name -> when it was last near or spoke with the bot
    const meet = name => { here.set(name, Date.now()); book.met(name); };

    ctx.at('spawn', life => life.every(LOOK_EVERY_MS, () => { for (const { username } of getNearbyPlayers(bot, NEAR)) if (username) meet(username); }));
    ctx.observe(MESSAGE, ({ args: [source] }) => { if (['player', 'bot'].includes(originOf(agent, source))) meet(source); });
    watchDeeds(ctx, (name, kind, what) => book.did(name, kind, what));
    ctx.listen(bot, 'messagestr', (text, _position, message) => {
        const others = Object.keys(bot.players ?? {}).filter(name => name !== agent.name);
        const killer = ownDeath(agent, text, message)?.split(/\bby /).slice(1).map(rest => nameAtStart(rest, others)).find(Boolean);
        if (killer) book.did(killer, 'killed');
    });
    ctx.every(SAVE_EVERY_MS, book.save);
    ctx.at('end', () => { book.save(); });
    ctx.own(book.save); // switched off while the bot plays

    ctx.intercept(INSTRUCTIONS, 'character', (next, text, role) => next(SPEAKERS.has(role) ? `${text}\n${RULE}` : text, role));
    ctx.intercept(SITUATION, 'memory', (next, role) => {
        const lines = next(role);
        if (!SPEAKERS.has(role)) return lines;
        for (const [name, at] of here) if (Date.now() - at > HERE_FOR_MS) here.delete(name);
        const latest = [...here].sort(([, a], [, b]) => b - a).slice(0, TOLD_AT_ONCE).map(([name]) => `- ${book.about(name)}`);
        return latest.length ? [...lines, `People here:\n${latest.join('\n')}`] : lines;
    });
    offerToDecider(ctx, {
        name: 'notePerson',
        description: 'Keep a fact about someone you know, to remember it when you meet again: what they are building, like, asked of you or promised.',
        properties: { player: { type: 'string', description: 'Their name.' }, note: { type: 'string', description: 'One short fact.' } },
        required: ['player', 'note'],
        perform(_agent, { player, note }) {
            const person = book.get(player);
            if (!person) throw new Error(`You don't know anyone named ${player}. You know: ${book.known().slice(0, 10).map(({ name }) => name).join(', ') || 'nobody yet'}`);
            book.note(person.name, note);
            return `Noted about ${person.name}.`;
        },
    });
    return book;
}
