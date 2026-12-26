// SPDX-License-Identifier: CC0-1.0
// A scorecard as a page of Markdown: one play, or several side by side.
import { ACTIVITIES } from './activity.js';
import { MILESTONES, OUTCOMES } from './scorecard.js';

const NONE = '-';
const NOT_RECORDED = 'not recorded';
const MOST_ROWS = 10; // of a list, so that the page stays one
const TIME_NAMES = { working: 'Working', walking: 'Walking', thinking: 'Thinking', hiding: 'Hiding (nights)', danger: 'Fighting or fleeing', stuck: 'Stuck', idle: 'Idle', dead: 'Dead' };

const inLine = text => String(text).replace(/\s+/g, ' ').trim();
const cell = text => inLine(text).replaceAll('|', '\\|');
const cut = (text, most) => (text.length > most ? `${text.slice(0, most - 1)}…` : text);
const number = n => Math.round(n).toLocaleString('en-US');
const seconds = ms => (ms === null ? NONE : `${(ms / 1000).toFixed(1)} s`);
const share = (part, whole) => (whole > 0 ? `${Math.round(100 * part / whole)}%` : NONE);
const dollars = usd => (usd === null ? NONE : `$${usd.toFixed(usd < 0.1 ? 4 : 2)}`);
/** A number of minutes: `7 min`, `2 h 05`. */
export const span = minutes => (minutes < 60 ? `${Math.round(minutes)} min` : `${Math.floor(Math.round(minutes) / 60)} h ${String(Math.round(minutes) % 60).padStart(2, '0')}`);
const list = (counts, most = 4) => {
    const entries = Array.isArray(counts) ? counts : Object.entries(counts);
    return entries.slice(0, most).map(([name, n]) => `${name} ${number(n)}`).join(', ') + (entries.length > most ? ', …' : '');
};
const table = (head, rows) => [`| ${head.map(cell).join(' | ')} |`, `|${'---|'.repeat(head.length)}`, ...rows.map(row => `| ${row.map(cell).join(' | ')} |`)].join('\n');
const alarmName = kind => kind.replaceAll('_', ' ');

/** The rows of the table every scorecard has: a name, and what each card says there. A row no card has anything for is left out. */
const ROWS = [
    ['Played', card => span(card.minutes) + (card.starts > 1 ? `, ${card.starts} starts` : '')],
    ...MILESTONES.map(({ name }) => [`First: ${name}`, card => { const at = card.milestones.find(each => each.name === name).minute; return at === null ? NONE : span(at); }]),
    ['Deaths', card => (card.deaths.count ? `${card.deaths.count} (${list(card.deaths.causes)})` : '0')],
    [`Jobs: ${OUTCOMES.slice(0, 4).join(' / ')}`, card => OUTCOMES.slice(0, 4).map(outcome => card.jobs[outcome]).join(' / ') + (card.jobs.error ? `, ${card.jobs.error} errors` : '')],
    ['Nudges', card => card.nudges],
    ['Alarms', card => card.alarms && (card.alarms.length ? list(Object.entries(card.alarms.reduce((counts, { kind }) => ({ ...counts, [alarmName(kind)]: (counts[alarmName(kind)] ?? 0) + 1 }), {}))) : 'none')],
    ...ACTIVITIES.map(activity => [`Time: ${TIME_NAMES[activity]}`, card => card.time && share(card.time[activity], Object.values(card.time).reduce((sum, ms) => sum + ms, 0))]),
    ['Actions', card => `${number(card.actions.count)}, ${share(card.actions.notOk, card.actions.count)} not ok`],
    ['Requests to models', card => number(card.requests.count) + (card.requests.failed ? `, ${number(card.requests.failed)} failed` : '')],
    ['Cost', card => dollars(card.requests.costUsd) + (card.requests.costUsd !== null && card.requests.unpriced ? ` (${number(card.requests.unpriced)} requests without a price)` : '')],
    ['Usual answer: Brain / Task', card => `${seconds(card.requests.brainMs)} / ${seconds(card.requests.taskMs)}`],
    ['Farthest from the start', card => (card.travel.farthest === null ? NONE : `${number(card.travel.farthest)} blocks`)],
    ['Lowest', card => (card.travel.lowest === null ? NONE : `y ${number(card.travel.lowest)}`)],
    ['The game\'s count: moved', card => card.game && `${number(card.game.movedBlocks)} blocks`],
    ['… mined', card => card.game && `${number(card.game.mined)} (${list(card.game.minedMost, 3)})`],
    ['… crafted', card => card.game && number(card.game.crafted)],
    ['… mobs killed', card => card.game && `${number(card.game.killed)}${card.game.killed ? ` (${list(card.game.killedMost, 3)})` : ''}`],
    ['… nights slept', card => card.game && number(card.game.slept)],
    ['… advancements', card => card.game && number(card.game.advancements.length)],
];

/** Who played, on what, in a line. */
function about(card) {
    const models = Object.entries(card.models).map(([model, roles]) => `${model.split('/').pop()} (${roles.join(', ')})`);
    return [
        `**${card.label}**`, [card.edition === 'bedrock' ? 'Bedrock' : card.edition === 'java' ? 'Java' : null, card.minecraftVersion].filter(Boolean).join(' '),
        card.version && `version ${card.version}${card.commit ? ` (${card.commit.slice(0, 8)}${card.dirty ? ', changed' : ''})` : ''}`,
        models.join(', '), `began ${card.startedAt.slice(0, 16).replace('T', ' ')} UTC`, card.ended && `ended: ${cut(card.ended, 60)}`,
    ].filter(Boolean).join(' · ');
}

const lostWords = lost => (lost === null ? NOT_RECORDED : Object.keys(lost).length ? list(Object.entries(lost).sort((a, b) => b[1] - a[1]), 5) : 'nothing');
/** The rows to show of a list, and a line for the ones left out. */
const shown = (rows, what) => [rows.slice(0, MOST_ROWS), rows.length > MOST_ROWS ? `\n\n${rows.length - MOST_ROWS} more ${what}.` : ''];

/** What only one play's page has room for. */
function details(card) {
    const parts = [];
    if (card.alarms?.length) {
        const [rows, more] = shown(card.alarms, 'alarms');
        parts.push(`## Alarms\n\n${table(['Began', 'Alarm', 'Went on for', 'What'], rows.map(alarm => [span(alarm.minute), alarmName(alarm.kind), alarm.lasted === null ? 'to the end' : span(alarm.lasted), alarm.text]))}${more}`);
    }
    if (card.deaths.count) {
        const [rows, more] = shown(card.deaths.list.map((death, i) => [i + 1, span(death.minute), death.cause, death.pos ? death.pos.map(Math.floor).join(', ') : NONE, lostWords(death.lost)]), 'deaths');
        parts.push(`## Deaths\n\n${table(['#', 'When', 'Cause', 'Where', 'Lost'], rows)}${more}`);
    }
    if (card.actions.longest.length) parts.push(`## Where Actions Took Longest\n\n${table(['Tool', 'In all', 'Calls'], card.actions.longest.map(tool => [tool.name, tool.ms < 60000 ? seconds(tool.ms) : span(tool.ms / 60000), number(tool.count)]))}`);
    if (card.actions.failing.length) parts.push(`## What Failed Most\n\n${table(['Tool', 'Failed', 'The last time'], card.actions.failing.map(tool => [tool.name, `${tool.failed} of ${tool.count}`, cut(inLine(tool.words), 140)]))}`);
    if (card.game?.advancements.length) parts.push(`## Advancements\n\n${card.game.advancements.join(', ')}`);
    return parts;
}

/**
 * @param {object[]} cards - from `scorecard`, one or more
 * @returns {string} Markdown
 */
export function asPage(cards) {
    const rows = ROWS.map(([name, of]) => [name, ...cards.map(of)]).filter(([, ...says]) => says.some(said => said !== null && said !== undefined))
        .map(row => row.map(said => said ?? NOT_RECORDED));
    return [
        `# Scorecard: ${cards.map(card => card.label).join(', ')}`, ...cards.map(about),
        table(['', ...cards.map(card => card.label)], rows),
        ...(cards.some(card => card.time === null) ? ['Where the time went, alarms and what deaths took are written by the run log, which was not on for every run here.'] : []),
        ...(cards.length === 1 ? details(cards[0]) : []),
    ].join('\n\n') + '\n';
}

/**
 * The last half minute before one death, second by second.
 * @param {object} card
 * @param {number} n - which death, from 1
 */
export function asBlackBox(card, n) {
    const death = card.deaths.list[n - 1];
    if (!death) throw new Error(`There is no death ${n}: it died ${card.deaths.count} times.`);
    const head = `# Death ${n} of ${card.label}\n\n${death.message ?? 'The server did not say how.'} ${span(death.minute)} in, at ${death.pos?.join(', ') ?? 'an unknown place'}. Lost: ${lostWords(death.lost)}.\n`;
    if (!death.seconds) return `${head}\nThe seconds before it were not recorded.\n`;
    return `${head}\n${table(['Seconds', 'Where', 'Health', 'Food', 'Doing', 'In hand', 'Near it'], death.seconds.map(each => [
        each.t, each.pos.join(', ') + (each.in ? ` in ${each.in}` : each.falling !== undefined ? ' in the air' : ''), each.health, each.food ?? NONE,
        each.activity + (each.action ? ` (${each.action})` : ''), each.held ?? NONE,
        each.near.map(([name, blocks, unseen]) => `${name} ${blocks}${unseen ? ' (unseen)' : ''}`).join(', ') || NONE,
    ]))}\n`;
}
