// SPDX-License-Identifier: CC0-1.0
// The bot's diary, as a module of the agent. Code writes down what happens (day.js), and once a day of the game is over,
// and was worth it, one request to a model writes it up (writer.js): at most one in twenty minutes, away from the
// conversation. What it says of people goes to the book of people. Whoever talks or decides is told what happened today,
// the last entry, and the ones that the people here or the place the bot is in bring to mind.
import path from 'node:path';
import { ask, defineModule, runAlone } from '../framework/index.js';
import { offerToDecider } from '../agents/mind_tool.js';
import { isCompanion } from '../character/mode.js';
import { whereFrom } from '../library/where.js';
import { getNearbyPlayers } from '../library/world.js';
import { SITUATION } from '../../models/points.js';
import { WORLD_MEMORY } from '../memory/points.js';
import { PEOPLE } from '../people/points.js';
import { scopeDir } from '../scope/files.js';
import { scopeOf, worldOf } from '../scope/scope.js';
import { daysAgo } from '../../utils/days.js';
import { createDiary, placeWords, speakersOf } from './book.js';
import { watchDay } from './day.js';
import { DIARY } from './points.js';
import { WRITING, dayText, factLine, readAnswer } from './writer.js';

const LOOK_EVERY_MS = 10_000, SAVE_EVERY_MS = 60_000, TRY_AGAIN_MS = 10 * 60_000;
const NAMED_WITHIN = 48; // a place this near names where something happened
const FACTS_TOLD = 5, ENTRIES_GIVEN = 3, PEOPLE_NEAR = 24, READ_AT_ONCE = 8;
const TOLD = new Set(['brain', 'conversation', 'rp']);

/** The bot's diary, as a module of the agent (docs/framework.md). */
export const diary = defineModule({
    name: 'diary',
    about: 'What a companion remembers of its days, written up by a model once a day of the game',
    enabled: (config, profile) => config.diary === true && isCompanion(config, profile),
    settings: ['diary'],
    // The people's deeds are the day's too: it listens to the book once every module is set up.
    follows: ['people'],
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. Its option: `dir`, where the diaries are kept, one for each world. */
export const installDiary = (agent, options) => runAlone(diary, agent, options);

function setup(ctx) {
    const { agent, bot, config } = ctx;
    const baseDir = ctx.options.dir ?? path.join('./bots', agent.name, 'diary');
    const openFor = world => createDiary({ world, dir: scopeDir(baseDir, world), name: agent.name });
    // Until the bot is in a world there is no day to write down: this one is kept nowhere.
    let book = createDiary({ world: '' });
    ctx.at('scope', life => {
        const world = worldOf(scopeOf(bot, config));
        if (book.world !== world) {
            book.save();
            book = openFor(world);
        }
        life.provide(DIARY, book);
    });

    const gameDay = () => bot.time?.day ?? null;

    const metSince = since => ask(agent, PEOPLE)?.known().filter(person => person.met >= since).map(person => person.name) ?? [];
    const isDue = () => book.isDue({ gameDay: gameDay(), besides: metSince(book.since()).length });

    let writing = null, notBefore = 0; // the day a model is at work on: { open, day }
    let ended = false;                 // the diary is closed for good: an answer that comes now is too late
    async function writeUp() {
        const open = book, people = ask(agent, PEOPLE);
        const day = open.close();
        writing = { open, day };
        try {
            const reply = await agent.prompter.promptAside('diary', WRITING, dayText({ day, met: metSince(day.since), latest: open.latest(ENTRIES_GIVEN) }));
            if (ended) return;
            const answer = readAnswer(reply, speakersOf(day));
            if (!answer) { console.warn('[diary] The answer held no entry, so the day goes unwritten.'); return; }
            open.write(answer, day);
            for (const { name, treated, note } of answer.people) {
                if (treated) people?.treated(name, treated);
                if (note) people?.note(name, note);
            }
        } catch (error) {
            if (ended) return;
            open.reopen(day);
            notBefore = Date.now() + TRY_AGAIN_MS;
            console.warn('[diary] The day could not be written up, and is kept for later:', error.message);
        } finally {
            writing = null;
            open.save();
        }
    }
    // Looked at before anything new is written down as well: what comes after dawn is of the new day.
    const turnPage = () => { if (!ended && !writing && Date.now() >= notBefore && isDue()) void writeUp(); };
    ctx.every(LOOK_EVERY_MS, turnPage);
    watchDay(ctx, {
        add: fact => { turnPage(); book.add({ ...fact, place: placeOf(agent, bot) }, { gameDay: gameDay() }); },
        hear: (speaker, text) => { turnPage(); book.hear(speaker, text, { gameDay: gameDay() }); },
    });
    // The people's book is there once every module is set up.
    ctx.at('plugins', life => {
        const { events } = ask(agent, PEOPLE) ?? {};
        if (events) life.listen(events, 'deed', deed => { turnPage(); book.deed(deed, { gameDay: gameDay() }); });
    });
    ctx.every(SAVE_EVERY_MS, () => book.save());
    const close = () => {
        if (ended) return;
        ended = true;
        // The answer won't come any more: the day is kept as it was.
        if (writing) { writing.open.reopen(writing.day); writing.open.save(); }
        book.save();
    };
    ctx.at('end', close);
    ctx.own(close); // switched off while the bot plays

    ctx.intercept(SITUATION, 'memory', (next, role) => {
        const lines = next(role);
        if (!TOLD.has(role)) return lines;
        const today = book.today().slice(-FACTS_TOLD).map(fact => `- ${factLine(fact)}`);
        const people = getNearbyPlayers(bot, PEOPLE_NEAR).map(({ username }) => username);
        const entries = new Set([...book.latest(1), ...book.reminders({ people, at: bot.entity?.position, dimension: bot.game?.dimension })]);
        return [...lines,
            ...(entries.size ? [`From your diary:\n${[...entries].map(entry => `- ${entryLine(entry, gameDay())}`).join('\n')}`] : []),
            ...(today.length ? [`Today so far:\n${today.join('\n')}`] : [])];
    });
    offerToDecider(ctx, {
        name: 'readDiary',
        description: 'Look in your diary for what happened before: with someone, at a place, or with a thing. Tells when, with whom and where.',
        properties: { about: { type: 'string', description: 'A name, a place or a word. Leave it out for the latest days.' } },
        required: [],
        perform(_agent, { about = '' }) {
            const found = book.search(about, READ_AT_ONCE);
            if (!found.length) return about ? `There is nothing about "${about}" in your diary.` : 'Your diary is empty.';
            return found.map(entry => entryLine(entry, gameDay(), bot)).join('\n');
        },
    });
}

/** Where the bot is, with the name it knows the place by, or the nearest one it has a name for. */
function placeOf(agent, bot) {
    const at = bot.entity?.position;
    if (!at) return null;
    const memory = ask(agent, WORLD_MEMORY);
    const name = memory?.placeAt(at)?.name;
    const near = name ? null : memory?.placesNear(at, { maxDistance: NAMED_WITHIN }).find(place => place.name && place.kind !== 'told')?.name;
    return { x: at.x, y: at.y, z: at.z, dimension: bot.game?.dimension, ...(name ? { name } : near ? { near } : {}) };
}

/** An entry in a line: when, with whom, where, and what. With `bot`, also exactly where that is from here. */
function entryLine({ at, gameDay, text, people, place }, dayNow, bot = null) {
    const where = bot && place ? `${placeWords(place) ?? 'at'} (${spotWords(place, bot)})` : placeWords(place);
    return `${[whenWords(at, gameDay, dayNow), people.length ? `with ${people.join(' and ')}` : null, where].filter(Boolean).join(', ')}: ${text}`;
}

/** When that was: by the days of the game within one real day, which people in it mean by "yesterday", or else by real ones. */
function whenWords(at, gameDay, dayNow) {
    const real = daysAgo(at);
    if (real !== 'today' || !Number.isFinite(gameDay) || !Number.isFinite(dayNow)) return real;
    const days = dayNow - gameDay;
    return days <= 0 ? 'earlier today' : days === 1 ? 'yesterday' : `${days} days of the game ago`;
}

function spotWords({ x, y, z, dimension }, bot) {
    if (dimension !== bot.game?.dimension) return `${x}, ${y}, ${z} in the ${dimension}`;
    return `${x}, ${y}, ${z}, ${whereFrom(bot.entity.position, { x, y, z })}`;
}
