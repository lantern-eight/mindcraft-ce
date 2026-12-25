// SPDX-License-Identifier: CC0-1.0
// Whether a line of open chat is for this bot. Plain code, from what anyone in the chat can tell: the name a line calls,
// who was just talking with whom, and, with several bots about, which of them stands nearest to the speaker. Each bot
// works it out for itself from the same signs, so of several bots one answers.
import { calledIn } from './names.js';

const TALK_LASTS_MS = 90_000; // how long two people go on with each other after the last word between them

/**
 * @param {object} options
 * @param {string} options.me - the bot's own name
 * @param {() => string[]} options.online - the names of everyone else on the server, bots included
 * @param {(name: string) => boolean} options.isBot - whether that is another bot, which answers for itself
 * @param {(a: string, b: string) => number|null} options.apart - how far apart two of them are, or null when the bot
 *   can't see one of them
 * @param {() => number} [options.now]
 */
export function createListener({ me, online, isBot, apart, now = Date.now }) {
    const talks = new Map(); // who -> { with, at }: whom each was last talking with
    const partnerOf = name => {
        const talk = talks.get(name);
        return talk && now() - talk.at < TALK_LASTS_MS ? talk.with : null;
    };
    const join = (a, b) => { const at = now(); talks.set(a, { with: b, at }); talks.set(b, { with: a, at }); };
    const mine = speaker => { talks.set(speaker, { with: me, at: now() }); return { for: 'me', why: null }; };
    const theirs = why => ({ for: 'other', why });

    function nearestIsMe(speaker, bots) {
        const own = apart(speaker, me);
        return own !== null && bots.every(bot => { const other = apart(speaker, bot); return other === null || own <= other; });
    }

    return {
        /**
         * @param {string} speaker
         * @param {string} text
         * @returns {{for: 'me'|'maybe'|'other', why: string|null}} whom the line is for; `why` says it in words
         */
        judge(speaker, text) {
            const others = online().filter(name => name !== me && name !== speaker);
            const { called, named, everyone } = calledIn(text, [me, ...others]);
            if (isBot(speaker)) {
                for (const name of named) if (name !== me) join(speaker, name);
                return theirs(`${speaker} is a bot, and was not talking to you`);
            }
            if (everyone || called.includes(me)) return mine(speaker);
            if (called.length) { join(speaker, called[0]); return theirs(`${speaker} was talking to ${called.join(' and ')}`); }
            if (named.includes(me)) return mine(speaker);
            const partner = partnerOf(speaker);
            if (partner === me) return mine(speaker);
            if (partner && isBot(partner)) { join(speaker, partner); return theirs(`${speaker} was talking to ${partner}`); }
            if (partner) { join(speaker, partner); return { for: 'maybe', why: `${speaker} and ${partner} were talking with each other` }; }
            const bots = others.filter(isBot);
            if (bots.length && !nearestIsMe(speaker, bots)) return theirs(`${speaker} has another bot nearer`);
            return mine(speaker);
        },
        /** The bot and someone have spoken: by whisper, or the bot answered them. */
        talkedWith(name) { talks.set(name, { with: me, at: now() }); },
    };
}
