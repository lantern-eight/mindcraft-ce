// SPDX-License-Identifier: CC0-1.0
// Whether a line of open chat is for this bot. Plain code, from what anyone in the chat can tell: the name a line calls,
// and who was just talking with whom. When that leaves several bots, they tell each other how lately each spoke with the
// speaker and how near it stands, and each reads the same answer out of the same table, so one of them answers.
import { calledIn } from './names.js';

const TALK_LASTS_MS = 90_000; // how long two people go on with each other after the last word between them

/** The bot a line that names nobody goes to: the one that spoke with its speaker last, or else the nearest, or else by name. */
function firstOf(table) {
    const least = (a, b) => (a ?? Infinity) === (b ?? Infinity) ? 0 : (a ?? Infinity) - (b ?? Infinity);
    return Object.entries(table).filter(([, told]) => told)
        .sort(([a, one], [b, other]) => least(one.spoke, other.spoke) || least(one.distance, other.distance) || (a < b ? -1 : 1))[0]?.[0] ?? null;
}

/**
 * @typedef {{spoke: number|null, distance: number|null}} Nearness - of one bot to a speaker: how long ago the two last
 *   spoke (ms), or null when they aren't talking with each other, and how far apart they are, or null when out of sight
 *
 * @param {object} options
 * @param {string} options.me - the bot's own name
 * @param {() => string[]} options.online - the names of everyone else on the server, bots included
 * @param {(name: string) => boolean} options.isBot - whether that is another bot, which answers for itself
 * @param {(a: string, b: string) => number|null} options.apart - how far apart two of them are, or null when the bot
 *   can't see one of them
 * @param {(speaker: string) => Promise<Record<string, Nearness|null>|null>} options.howNear - what every bot tells of
 *   itself, null for one that answers no open chat of this speaker's; null when they can't be asked
 * @param {() => number} [options.now]
 */
export function createListener({ me, online, isBot, apart, howNear, now = Date.now }) {
    const talks = new Map(); // who -> { with, at }: whom each was last talking with
    const toAll = new Set(); // whose last line was to everyone: an answer to it is no talk between two
    const talkOf = name => {
        const talk = talks.get(name);
        return talk && now() - talk.at < TALK_LASTS_MS ? talk : null;
    };
    const join = (a, b) => { const at = now(); talks.set(a, { with: b, at }); talks.set(b, { with: a, at }); };
    const talkedWith = name => { talks.set(name, { with: me, at: now() }); };
    const mine = speaker => { talkedWith(speaker); return { for: 'me', why: null }; };
    const theirs = why => ({ for: 'other', why });
    const nearnessTo = (bot, speaker) => {
        const talk = talkOf(speaker);
        return { spoke: talk?.with === bot ? now() - talk.at : null, distance: apart(speaker, bot) };
    };

    /** Which of these bots takes a line that doesn't name one of them alone. */
    async function whoAnswers(speaker, bots) {
        const told = await howNear(speaker) ?? {};
        const here = Object.fromEntries(bots.map(bot => [bot, told[bot] ?? null]));
        return firstOf(here) ?? firstOf(Object.fromEntries(bots.map(bot => [bot, nearnessTo(bot, speaker)])));
    }

    return {
        /**
         * @param {string} speaker
         * @param {string} text
         * @returns {Promise<{for: 'me'|'maybe'|'other', why: string|null}>} whom the line is for; `why` says it in words
         */
        async judge(speaker, text) {
            const others = online().filter(name => name !== me && name !== speaker);
            const isCommand = text.trim().startsWith('!'); // the names in it are what it is about, and it is for no player
            const { called, named, everyone, shared } = isCommand ? { called: [], named: [], everyone: false, shared: null } : calledIn(text, [me, ...others]);
            if (isBot(speaker)) {
                for (const name of named) if (name !== me) join(speaker, name);
                return theirs(`${speaker} is a bot, and was not talking to you`);
            }
            if (everyone) {
                talks.delete(speaker);
                toAll.add(speaker);
                return { for: 'me', why: null };
            }
            toAll.delete(speaker);
            if (called.includes(me)) return mine(speaker);
            if (called.length) { join(speaker, called[0]); return theirs(`${speaker} was talking to ${called.join(' and ')}`); }
            if (named.includes(me)) return mine(speaker);
            // "andy" with an Andy_1 and an Andy_2 about: one of them answers.
            const alike = shared?.names.filter(name => name === me || isBot(name)) ?? [];
            if (alike.length) {
                const answers = await whoAnswers(speaker, alike);
                if (answers === me) return mine(speaker);
                join(speaker, answers);
                return theirs(`${speaker} was talking to ${answers}`);
            }
            if (shared?.called) { join(speaker, shared.names[0]); return theirs(`${speaker} was talking to ${shared.names.join(' or ')}`); }
            const partner = talkOf(speaker)?.with, person = !isCommand && partner && partner !== me && !isBot(partner) ? partner : null;
            const bots = others.filter(isBot);
            const answers = bots.length ? await whoAnswers(speaker, [me, ...bots]) : me;
            if (person) join(speaker, person);
            else if (answers !== me) join(speaker, answers);
            if (answers !== me) return theirs(`${speaker} was talking to ${answers}, or has it nearer`);
            return person ? { for: 'maybe', why: `${speaker} and ${person} were talking with each other` } : mine(speaker);
        },
        /** What this bot tells the others of itself and a speaker. */
        nearnessOf: speaker => nearnessTo(me, speaker),
        /** Someone has spoken with the bot alone, by whisper. */
        talkedWith,
        /** The bot has answered someone. */
        answered(name) { if (!toAll.has(name)) talkedWith(name); },
    };
}
