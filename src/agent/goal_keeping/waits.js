// SPDX-License-Identifier: CC0-1.0
// What a goal can wait for, in words the Brain writes ("player Sam", "item wheat 10", "night", "20 minutes", "asked"),
// and whether it has come. Only what any player knows is asked: who is on the server, the bag, the time.
import { heldCount } from '../goals/goals.js';
import { getPlayerEntry } from '../library/world.js';

const MINUTE = 60000;
export const LONGEST_WAIT_MS = 60 * MINUTE; // what hasn't come by then is brought up again, but for being asked
export const FORMS = '"player <name>", "item <item> <count>", "day", "night", "<n> minutes" or "asked" (until a player asks for it)';

const NIGHT = { from: 13000, to: 23000 };
const isNight = bot => { const time = bot.time?.timeOfDay; return time >= NIGHT.from && time < NIGHT.to; };

const KINDS = [
    { form: /^player[\s:]+(\w+)$/i, read: ([, name]) => ({ met: bot => Boolean(getPlayerEntry(bot, name)), news: `${name} is on the server` }) },
    { form: /^item[\s:]+(?:minecraft:)?([a-z0-9_]+)(?:[\s:]+(\d+))?$/i, read: ([, item, count = 1]) =>
        ({ met: bot => heldCount(bot, item.toLowerCase()) >= Number(count), news: `you have ${count} ${item.toLowerCase()}` }) },
    { form: /^day$/i, read: () => ({ met: bot => !isNight(bot), news: 'it is day' }) },
    { form: /^night$/i, read: () => ({ met: isNight, news: 'it is night' }) },
    { form: /^(?:minutes?[\s:]+)?(\d+)(?:\s*min(?:ute)?s?)?$/i, read: ([, count]) =>
        ({ met: (_bot, waited) => waited >= Number(count) * MINUTE, news: `${count} minutes have passed`, patient: true }) },
    { form: /^asked$/i, read: () => ({ met: () => false, news: '', patient: true }) },
];

/**
 * What a goal waits for.
 * @param {string} text
 * @returns {{met: (bot: object, waitedMs: number) => boolean, news: string, patient?: boolean}|null} whether it has come;
 *   the words for when it has; and whether it is waited for however long it takes. Null when the text is none of `FORMS`
 */
export function readWait(text) {
    for (const { form, read } of KINDS) {
        const match = String(text ?? '').trim().match(form);
        if (match) return read(match);
    }
    return null;
}
