// SPDX-License-Identifier: CC0-1.0
// What a play came to, worked out from the traces of its runs. Plain code over what `readPlay` (play.js) gives.
//
// A play is one bot in one world for a stretch of time. Its process may have started more than once in it, so it can
// have several runs. Every count is over all of them, and every time is minutes since the first began.
//
// A trace from before the run log, or from a bot with it off, has no samples and no alarms. What can only come from
// those is null then, and the page says that it was not recorded.
import { ACTIVITIES } from './activity.js';

const MINUTE = 60_000;
const TOOLS = '(?:pickaxe|axe|sword|shovel|hoe|spear)', ARMOR = '(?:helmet|chestplate|leggings|boots)';

/** The steps of getting on in the game: each is reached the first time the bot has a thing that `has` it, or is in that place. */
export const MILESTONES = Object.freeze([
    { name: 'Wooden pickaxe', has: /^wooden_pickaxe$/ },
    { name: 'Stone tools', has: /^stone_(?:pickaxe|axe|sword)$/ },
    { name: 'Bed', has: /^(?:\w+_)?bed$/ },
    { name: 'Iron', has: /^(?:raw_iron|iron_ingot)$/ },
    { name: 'Iron tools or armor', has: new RegExp(`^iron_(?:${TOOLS}|${ARMOR})$`) },
    { name: 'Diamond', has: /^diamond$/ },
    { name: 'Diamond tools or armor', has: new RegExp(`^diamond_(?:${TOOLS}|${ARMOR})$`) },
    { name: 'The Nether', in: /nether/ },
]);

// How a job says that it is over, or asks for more tools: nothing was tried in the game. The jobs are counted by themselves.
const NOT_ACTIONS = new Set(['taskDone', 'taskBlocked', 'requestTools']);

/** The ways a job ends, in the order the page lists them. */
export const OUTCOMES = Object.freeze(['done', 'blocked', 'paused', 'stopped', 'error']);

const median = values => {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b), middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const counted = values => {
    const counts = {};
    for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
    return Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1]));
};

/**
 * What a bot died of, in a word or two, from what the server said of it. A fall that a mob had a hand in is a fall.
 * @param {string|null} message - in either edition's words
 * @param {string|null} [bot] - its name, which the message begins with and which may hold any word
 */
export function causeOf(message, bot = null) {
    const text = String(message ?? '');
    // A Bedrock server names a mob by its key: `%entity.zombie.name`.
    const said = (bot && text.startsWith(bot) ? text.slice(bot.length) : text).replace(/%entity\.(?:minecraft:)?([\w.]+?)(?:_v2)?\.name/g, (_, name) => name).toLowerCase();
    if (!said) return 'not said';
    // Before whoever did it, whose name and weapon may hold any word too.
    const what = said.split(/ (?:by|while|using) /)[0];
    const known = [[/\bfell\b|\bfall\b|hit the ground/, 'fall'], [/drown/, 'drowning'], [/\blava\b/, 'lava'], [/\bflames\b|\bburn|\bfire\b/, 'fire'],
        [/starved/, 'hunger'], [/suffocated|squashed|squished/, 'suffocation'], [/froze/, 'cold']].find(([words]) => words.test(what));
    if (known) return known[1];
    const by = /\bby (?:an? )?(.+?)(?: (?:using|with|while) .*)?$/.exec(said)?.[1];
    return by ? by.replaceAll('_', ' ').replace(/[.!]$/, '') : 'other';
}

/**
 * @param {object} play - from `readPlay`: `runs`, each `{ manifest, events, calls }`, oldest first; and what a harness
 *   added: `nudges`, `game` (game_stats.js), `label`
 * @param {object} [options]
 * @param {number|null} [options.minutes] - only this much of it, from its start, to set beside another
 * @returns {object} the card, plain data
 */
export function scorecard(play, { minutes: most = null } = {}) {
    const { runs } = play;
    const starts = runs.map(run => Date.parse(run.manifest?.startedAt ?? '')).filter(Number.isFinite);
    const began = starts.length ? Math.min(...starts) : runs.flatMap(run => run.events)[0]?.ts ?? 0;
    const minute = ts => (ts - began) / MINUTE;
    const within = each => most === null || minute(each.ts) <= most;
    const events = runs.flatMap(run => run.events).filter(within), calls = runs.flatMap(run => run.calls).filter(within);
    const of = type => events.filter(event => event.type === type);
    const last = Math.max(began, ...lastOf(events), ...lastOf(calls));
    const cut = events.length + calls.length < runs.reduce((sum, run) => sum + run.events.length + run.calls.length, 0);
    const samples = of('sample');
    // How the bot stood, from every record that says so.
    const looks = [
        ...samples.map(({ ts, pos, dim, bag }) => ({ ts, pos, dim, bag })),
        ...calls.filter(call => call.state).map(({ ts, state }) => ({ ts, pos: state.pos, dim: state.dim, bag: state.inventory })),
        ...of('directive_end').filter(event => event.state).map(({ ts, state }) => ({ ts, pos: state.pos, dim: state.dim, bag: state.inventory })),
    ].sort((a, b) => a.ts - b.ts);
    const { manifest } = runs.at(-1) ?? {};
    return {
        label: play.label ?? manifest?.botName ?? 'bot', bot: manifest?.botName ?? null,
        edition: manifest?.edition ?? null, minecraftVersion: manifest?.minecraftVersion ?? null,
        version: manifest?.fork?.version ?? null, commit: manifest?.fork?.commit ?? null, dirty: manifest?.fork?.dirty ?? null,
        models: modelsOf(calls), startedAt: new Date(began).toISOString(), minutes: minute(last), starts: runs.length,
        ended: cut ? null : of('run_end').at(-1)?.reason ?? null,
        milestones: MILESTONES.map(({ name, has, in: place }) => ({ name, minute: reached(looks, has, place, minute) })),
        deaths: deathsOf(events, minute, manifest?.botName), jobs: Object.fromEntries(OUTCOMES.map(outcome => [outcome, of('directive_end').filter(event => event.outcome === outcome).length])),
        nudges: play.nudges ? play.nudges.filter(ts => within({ ts })).length : null,
        time: timeOf(samples), alarms: samples.length ? alarmsOf(of('alarm'), minute) : null,
        actions: actionsOf(of('tool_end')), requests: requestsOf(calls), travel: travelOf(looks),
        // The game's own counts are of the whole play, and can't be cut short.
        game: cut ? null : play.game ?? null,
    };
}

const lastOf = records => (records.length ? [records.reduce((most, { ts }) => Math.max(most, ts), 0)] : []);

/** The models that answered, each with the roles it had. */
function modelsOf(calls) {
    const roles = {};
    for (const { model, role } of calls) if (model) (roles[model] ??= new Set()).add(role);
    return Object.fromEntries(Object.entries(roles).map(([model, set]) => [model, [...set]]));
}

function reached(looks, has, place, minute) {
    const found = looks.find(({ bag, dim }) => (place ? place.test(dim ?? '') : Object.keys(bag ?? {}).some(name => has.test(name))));
    return found ? Math.max(0, minute(found.ts)) : null;
}

function deathsOf(events, minute, bot) {
    const boxes = events.filter(event => event.type === 'black_box');
    const list = events.filter(event => event.type === 'death').map(({ ts, message, pos }) => {
        // The box was written once the bot was back, and says when it died.
        const box = boxes.find(({ diedAt }) => Math.abs(diedAt - ts) <= 5000);
        return { minute: minute(ts), cause: causeOf(message, bot), message, pos, lost: box?.lost ?? null, seconds: box?.seconds ?? null };
    });
    return { count: list.length, causes: counted(list.map(death => death.cause)), list };
}

/** What the time went on, in milliseconds for each activity; null when it was not recorded. */
function timeOf(samples) {
    if (!samples.length) return null;
    const time = Object.fromEntries(ACTIVITIES.map(activity => [activity, 0]));
    for (const sample of samples) for (const [activity, ms] of Object.entries(sample.time ?? {})) time[activity] = (time[activity] ?? 0) + ms;
    return time;
}

/** Each alarm that was raised: when the trouble began, how long it went on, or null for one that was never over. */
function alarmsOf(events, minute) {
    const alarms = [];
    for (const { ts, kind, state, text, since } of events) {
        if (state === 'raised') alarms.push({ kind, minute: minute(since), lasted: null, text });
        else {
            const open = alarms.findLast(alarm => alarm.kind === kind && alarm.lasted === null);
            if (open) open.lasted = minute(ts) - open.minute;
        }
    }
    return alarms;
}

function actionsOf(ended) {
    const ends = ended.filter(({ name }) => !NOT_ACTIONS.has(name)), tools = new Map();
    for (const { name, ran, status, text, durationMs } of ends) {
        const tool = ran ?? name, known = tools.get(tool) ?? { name: tool, count: 0, failed: 0, ms: 0, words: '' };
        tools.set(tool, known);
        known.count++;
        known.ms += durationMs ?? 0;
        if (status === 'failed' || status === 'blocked') { known.failed++; known.words = String(text ?? ''); }
    }
    const all = [...tools.values()];
    const top = by => all.filter(tool => tool[by] > 0).sort((a, b) => b[by] - a[by]).slice(0, 5);
    return { count: ends.length, notOk: ends.filter(({ status }) => status !== 'ok').length, failing: top('failed'), longest: top('ms') };
}

function requestsOf(calls) {
    const cost = calls.map(call => call.usage?.costUsd).filter(Number.isFinite);
    const answer = role => median(calls.filter(call => call.role === role && call.status === 'ok').map(call => call.latencyMs));
    return {
        count: calls.length, failed: calls.filter(({ status }) => status === 'error' || status === 'timeout').length,
        costUsd: cost.length ? cost.reduce((sum, usd) => sum + usd, 0) : null, unpriced: calls.length - cost.length,
        brainMs: answer('brain'), taskMs: answer('task') ?? answer('conversation'),
    };
}

/** How far the bot got from where it began, across the ground, and how deep. */
function travelOf(looks) {
    const overworld = looks.filter(({ pos, dim }) => pos && /overworld/.test(dim ?? 'overworld'));
    if (!overworld.length) return { farthest: null, lowest: null };
    const [x, , z] = overworld[0].pos;
    return {
        farthest: overworld.reduce((most, { pos }) => Math.max(most, Math.hypot(pos[0] - x, pos[2] - z)), 0),
        lowest: overworld.reduce((least, { pos }) => Math.min(least, pos[1]), Infinity),
    };
}
