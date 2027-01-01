// SPDX-License-Identifier: CC0-1.0
// The bot's own recent deaths on the way it explores.
//
// A person who was shot twice on the way east remembers it when they set out again. The bot is told so as part of what
// exploring answers, as a fact and no more: where to go is the model's to decide. Left to choose its way itself, the bot takes
// another one (heading.js). Plain arithmetic on what death recovery keeps (its RECENT_DEATHS slot).
const RECENT_MS = 3_600_000;  // an hour
const FAR = 160;              // blocks on: farther is another trip
const BESIDE = 32;            // blocks to either side of the way that count as on it
const WIDENS = 0.5;           // and by how much more for each block on: a heading is rough
const TIMES = ['', 'once', 'twice'];

const tens = blocks => Math.max(10, Math.round(blocks / 10) * 10);
const timesOf = n => TIMES[n] ?? `${n} times`;
const withArticle = name => `${/^[aeiou]/.test(name) ? 'an' : 'a'} ${name}`;
const listOf = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/**
 * The recent deaths that lie on a way, with how far on each is, the nearest first.
 * @param {object} options
 * @param {{at: number, spot: {x: number, z: number}, dimension: string, mob: string|null}[]} options.deaths
 * @param {{x: number, z: number}} options.here
 * @param {number} options.angle - the way, as heading.js has it
 * @param {string} options.dimension - the one the bot is in
 * @param {number} [options.now]
 */
function onTheWay({ deaths, here, angle, dimension, now = Date.now() }) {
    return deaths.filter(death => death.dimension === dimension && now - death.at <= RECENT_MS).map(death => {
        const dx = death.spot.x - here.x, dz = death.spot.z - here.z;
        return { ...death, on: dx * Math.cos(angle) + dz * Math.sin(angle), beside: Math.abs(dz * Math.cos(angle) - dx * Math.sin(angle)) };
    }).filter(({ on, beside }) => on > 0 && on <= FAR && beside <= Math.max(BESIDE, on * WIDENS)).sort((a, b) => a.on - b.on);
}

/** Whether the bot died on a way lately. @param {object} options - as for deathsThatWay */
export const diedThatWay = options => onTheWay(options).length > 0;

/**
 * A sentence on the recent deaths that way, or nothing: "You died twice that way in the last 26 minutes, to a pillager, about
 * 60 blocks on."
 * @param {object} options - `deaths`, `here`, `angle`, `dimension` and `now`
 * @returns {string}
 */
export function deathsThatWay({ now = Date.now(), ...options }) {
    const found = onTheWay({ now, ...options });
    if (!found.length) return '';
    const minutes = Math.max(1, Math.ceil((now - Math.min(...found.map(death => death.at))) / 60_000));
    const known = found.filter(death => death.mob), killers = [...new Set(known.map(death => death.mob))].map(withArticle);
    const by = killers.length ? `, ${known.length < found.length ? `${timesOf(known.length)} ` : ''}to ${listOf(killers)}` : '';
    const from = tens(found[0].on), to = tens(found.at(-1).on);
    return `You died ${timesOf(found.length)} that way in the last ${minutes === 1 ? 'minute' : `${minutes} minutes`}${by}, `
        + `${to - from > 20 ? `${from} to ${to}` : `about ${from}`} blocks on.`;
}
