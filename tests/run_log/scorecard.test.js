// SPDX-License-Identifier: CC0-1.0
// What a scorecard makes of the traces of a play, and the page it is shown on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gameStats, offlineId } from '../../src/agent/run_log/game_stats.js';
import { asBlackBox, asPage } from '../../src/agent/run_log/page.js';
import { readPlay, runsSince } from '../../src/agent/run_log/play.js';
import { causeOf, scorecard } from '../../src/agent/run_log/scorecard.js';
import { tempDir } from '../helpers/temp_dir.js';

const PRINT = fileURLToPath(new URL('../../src/agent/run_log/print.js', import.meta.url));
const BEGAN = Date.UTC(2026, 0, 31, 18, 0, 0);
const at = minute => BEGAN + minute * 60_000;

/** Writes a run's folder as the recorder leaves it, `minute` minutes into the play. */
function writeRun(root, { bot = 'Bot', minute = 0, events = [], calls = [], id = 'aaaa', ended = true } = {}) {
    const start = new Date(at(minute)), name = `${start.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')}-${id}`;
    const dir = path.join(root, bot, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ botName: bot, startedAt: start.toISOString(), edition: 'java', minecraftVersion: '26.4', fork: { version: '3.8.0', commit: '0123456789abcdef', dirty: false }, ...(ended ? { endedAt: '' } : {}) }));
    const lines = records => records.map(record => JSON.stringify(record)).join('\n');
    writeFileSync(path.join(dir, 'events.jsonl'), lines(events));
    // A process that died left half a line.
    writeFileSync(path.join(dir, 'calls.jsonl'), `${lines(calls)}\n{"callId":"c99","ts":`);
    return dir;
}
const sample = (minute, bag, time = {}, extra = {}) => ({ type: 'sample', ts: at(minute), pos: [0, 64, 0], dim: 'overworld', bag, time, ...extra });
const call = (minute, role, extra = {}) => ({ ts: at(minute), role, model: 'maker/some-model', latencyMs: 2000, status: 'ok', usage: { costUsd: 0.01 }, messages: ['a long prompt'], ...extra });

const EVENTS = [
    { type: 'run_start', ts: at(0) },
    sample(1, { oak_log: 3 }, { walking: 30_000, working: 30_000 }),
    sample(5, { wooden_pickaxe: 1, stone_axe: 1 }, { working: 240_000 }),
    { type: 'tool_end', ts: at(6), name: 'collectBlocks', status: 'failed', text: 'No | way.', durationMs: 90_000 },
    { type: 'tool_end', ts: at(7), name: 'useTool', ran: 'goToBed', status: 'ok', text: '', durationMs: 5000 },
    { type: 'death', ts: at(8), message: 'Bot was slain by Zombie', pos: [10.4, 60, -3.2] },
    { type: 'black_box', ts: at(8) + 3000, diedAt: at(8), lost: { stone_axe: 1 }, seconds: [{ t: -1, pos: [10, 60, -3], health: 2, food: 9, activity: 'danger', action: 'mode:self_defense', near: [['zombie', 1.2], ['creeper', 6, 'unseen']] }] },
    { type: 'alarm', ts: at(20), kind: 'trapped', state: 'raised', since: at(10), text: 'It has tried to get away.' },
    { type: 'alarm', ts: at(25), kind: 'trapped', state: 'cleared', since: at(10), text: 'It has got away.' },
    { type: 'tool_end', ts: at(26), name: 'taskBlocked', status: 'blocked', text: 'No way up.', durationMs: 1 },
    { type: 'directive_end', ts: at(26), outcome: 'done' },
    { type: 'run_end', ts: at(30), reason: 'Disconnected.' },
];
const LATER = [sample(41, { iron_pickaxe: 1 }, { stuck: 60_000 }, { pos: [30, 12, 40] }), { type: 'directive_end', ts: at(45), outcome: 'blocked' },
    { type: 'alarm', ts: at(50), kind: 'stalled', state: 'raised', since: at(40), text: 'Nothing.' }, { type: 'run_end', ts: at(60), reason: 'Stopped (SIGINT).' }];

async function twoStarts(extra) {
    const root = tempDir('scorecard-');
    const runs = [
        writeRun(root, { events: EVENTS, calls: [call(1, 'brain'), call(2, 'task', { latencyMs: 1000 }), call(3, 'task', { status: 'error', usage: null }), call(4, 'task', { state: { pos: [0, 64, 0], dim: 'overworld', inventory: { white_bed: 1 } } })] }),
        writeRun(root, { minute: 40, id: 'bbbb', events: LATER }),
    ];
    return { root, runs, play: await readPlay(runs, extra) };
}

test('a card counts over every start of a play, in minutes from the first', async () => {
    const { play } = await twoStarts({ nudges: [at(12), at(50)] });
    const card = scorecard(play);
    assert.equal(card.minutes, 60);
    assert.equal(card.starts, 2);
    assert.equal(card.ended, 'Stopped (SIGINT).');
    assert.deepEqual(card.milestones.filter(({ minute }) => minute !== null), [
        { name: 'Wooden pickaxe', minute: 5 }, { name: 'Stone tools', minute: 5 }, { name: 'Bed', minute: 4 }, { name: 'Iron tools or armor', minute: 41 }]);
    assert.deepEqual(card.jobs, { done: 1, blocked: 1, paused: 0, stopped: 0, error: 0 });
    assert.equal(card.nudges, 2);
    assert.deepEqual(Object.entries(card.time).filter(([, ms]) => ms), [['working', 270_000], ['walking', 30_000], ['stuck', 60_000]]);
    assert.deepEqual(card.travel, { farthest: 50, lowest: 12 });
    assert.deepEqual(card.models, { 'maker/some-model': ['brain', 'task'] });
    assert.deepEqual([card.requests.count, card.requests.failed, card.requests.unpriced, card.requests.costUsd.toFixed(2)], [4, 1, 1, '0.03']);
    assert.deepEqual([card.requests.brainMs, card.requests.taskMs], [2000, 1500]);
});

test('a death has its black box beside it, and an alarm how long it went on', async () => {
    const card = scorecard((await twoStarts()).play);
    assert.deepEqual(card.deaths.causes, { zombie: 1 });
    assert.deepEqual(card.deaths.list[0].lost, { stone_axe: 1 });
    assert.deepEqual(card.alarms.map(({ kind, minute, lasted }) => [kind, minute, lasted]), [['trapped', 10, 15], ['stalled', 40, null]]);
});

test('a tool that another one ran is counted under its own name, and a job\'s report is no action', async () => {
    const { actions } = scorecard((await twoStarts()).play);
    assert.deepEqual(actions.longest.map(({ name, ms }) => [name, ms]), [['collectBlocks', 90_000], ['goToBed', 5000]]);
    assert.deepEqual(actions.failing.map(({ name, failed }) => [name, failed]), [['collectBlocks', 1]]);
    assert.deepEqual([actions.count, actions.notOk], [2, 1]);
});

test('only the first minutes of a play can be asked for', async () => {
    const { play } = await twoStarts({ nudges: [at(12), at(50)] });
    const card = scorecard({ ...play, game: { mined: 1 } }, { minutes: 15 });
    assert.equal(card.nudges, 1);
    assert.equal(card.jobs.done, 0);
    assert.equal(card.deaths.count, 1);
    assert.equal(card.game, null, 'the game counted the whole of it');
    assert.equal(card.ended, null);
});

test('a trace from before the run log says what was not recorded, and counts the rest', async () => {
    const root = tempDir('scorecard-');
    const play = await readPlay([writeRun(root, { events: EVENTS.filter(({ type }) => !['sample', 'black_box', 'alarm'].includes(type)), calls: [call(3, 'task', { state: { pos: [0, 64, 0], inventory: { stone_pickaxe: 1 } } })] })]);
    const card = scorecard(play);
    assert.equal(card.time, null);
    assert.equal(card.alarms, null);
    assert.equal(card.deaths.list[0].lost, null);
    assert.equal(card.milestones.find(({ name }) => name === 'Stone tools').minute, 3);
    const page = asPage([card]);
    assert.doesNotMatch(page, /Time: /);
    assert.match(page, /written by the run log/);
    assert.match(asBlackBox(card, 1), /were not recorded/);
});

test('what a bot died of is read from either edition\'s words', () => {
    const causes = {
        'Bot was slain by Zombie': 'zombie', 'Bot was slain by %entity.zombie_villager_v2.name': 'zombie villager', 'Bot was shot by %entity.skeleton.name': 'skeleton',
        'Bot was shot by Skeleton using Bow': 'skeleton', 'Bot was blown up by Creeper': 'creeper', 'Bot was doomed to fall by Skeleton': 'fall', 'Bot hit the ground too hard': 'fall',
        'Bot fell from a high place': 'fall', 'Bot drowned': 'drowning', 'Bot tried to swim in lava': 'lava', 'Bot starved to death': 'hunger', 'Bot burned to death': 'fire',
        'Bot suffocated in a wall': 'suffocation', 'Bot died': 'other', '': 'not said',
    };
    for (const [message, cause] of Object.entries(causes)) assert.equal(causeOf(message), cause, message);
    assert.equal(causeOf(null), 'not said');
    // Neither a name nor a weapon is what it died of.
    const named = {
        'Firefly was slain by Zombie': 'zombie', 'Firefly burned to death': 'fire', 'Firefly fell from a high place': 'fall', 'Firefly was slain by Zombie using Fire Sword': 'zombie',
        'Firefly was fireballed by Ghast': 'ghast', 'Firefly was slain by Fallen Knight': 'fallen knight', 'Firefly walked into fire while fighting Zombie': 'fire',
        'Firefly was doomed to fall by Skeleton using Bow of Lava': 'fall', 'Firefly was squashed by a falling anvil': 'suffocation',
    };
    for (const [message, cause] of Object.entries(named)) assert.equal(causeOf(message, 'Firefly'), cause, message);
});

test('one play fills a page, and several stand side by side', async () => {
    const { play } = await twoStarts();
    const card = scorecard(play), page = asPage([card]);
    for (const line of ['# Scorecard: Bot', '| Played | 1 h 00, 2 starts |', '| First: Stone tools | 5 min |', '| First: Diamond | - |', '| Deaths | 1 (zombie 1) |', '| Time: Stuck | 17% |',
        '| Alarms | trapped 1, stalled 1 |', '| 10 min | trapped | 15 min | It has tried to get away. |', '| 40 min | stalled | to the end | Nothing. |', '| 1 | 8 min | zombie | 10, 60, -4 | stone_axe 1 |',
        '| collectBlocks | 1 of 1 | No \\| way. |']) assert.ok(page.includes(line), `${line}\n\n${page}`);
    assert.doesNotMatch(page, /Nudges|game's count/, 'what there is nothing of is left out');
    const both = asPage([card, { ...card, label: 'Other', game: { movedBlocks: 1234, mined: 5, minedMost: [['stone', 5]], crafted: 0, killed: 0, killedMost: [], slept: 1, advancements: [] } }]);
    assert.match(both, /\| {2}\| Bot \| Other \|/);
    assert.match(both, /moved \| not recorded \| 1,234 blocks \|/);
    assert.doesNotMatch(both, /## Deaths/);
});

test('a death is told second by second, with what the bot never saw', async () => {
    const text = asBlackBox(scorecard((await twoStarts()).play), 1);
    assert.match(text, /Bot was slain by Zombie 8 min in/);
    assert.match(text, /\| -1 \| 10, 60, -3 \| 2 \| 9 \| danger \(mode:self_defense\) \| - \| zombie 1\.2, creeper 6 \(unseen\) \|/);
    assert.throws(() => asBlackBox({ label: 'Bot', deaths: { count: 0, list: [] } }, 1), /no death 1/);
});

test('the game\'s own counts are read from a saved world', () => {
    const world = tempDir('world-');
    assert.equal(gameStats(world, 'Bot'), null);
    for (const kind of ['stats', 'advancements']) mkdirSync(path.join(world, 'players', kind), { recursive: true });
    const id = offlineId('Bot');
    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-3[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    writeFileSync(path.join(world, 'players/stats', `${id}.json`), JSON.stringify({ stats: {
        'minecraft:custom': { 'minecraft:walk_one_cm': 10_000, 'minecraft:sprint_one_cm': 5000, 'minecraft:fall_one_cm': 9900, 'minecraft:sleep_in_bed': 2 },
        'minecraft:mined': { 'minecraft:stone': 7, 'minecraft:dirt': 9 } } }));
    writeFileSync(path.join(world, 'players/advancements', `${id}.json`), JSON.stringify({ DataVersion: 1, 'minecraft:story/mine_stone': { done: true }, 'minecraft:recipes/misc/stick': { done: true }, 'minecraft:story/root': { done: false } }));
    const { movedBlocks, mined, minedMost, slept, advancements } = gameStats(world, 'Bot');
    assert.deepEqual({ movedBlocks, mined, minedMost, slept, advancements }, { movedBlocks: 150, mined: 16, minedMost: [['dirt', 9], ['stone', 7]], slept: 2, advancements: ['story/mine_stone'] });
});

test('the command finds the bot that played last, a bot by name, and all runs since a time', async () => {
    const { root } = await twoStarts();
    writeRun(root, { bot: 'Earlier', minute: -60, events: [{ type: 'run_start', ts: at(-60) }, sample(-50, {})] });
    const print = (...args) => execFileSync(process.execPath, [PRINT, `--root=${root}`, ...args], { encoding: 'utf8' });
    assert.match(print(), /# Scorecard: Bot\n[^]*\| Played \| 20 min \|/, 'its latest start alone');
    assert.match(print('--since=2026-01-31T18:00Z'), /\| Played \| 1 h 00, 2 starts \|/);
    assert.match(print('--since=2026-01-31T16:00Z'), /# Scorecard: Bot, Earlier/);
    assert.equal(JSON.parse(print('--bot=Earlier', '--json'))[0].bot, 'Earlier');
    const out = path.join(root, 'card.md');
    print(`--out=${out}`);
    assert.match(readFileSync(out, 'utf8'), /# Scorecard/);
    const wrong = spawnSync(process.execPath, [PRINT, `--root=${root}`, '--bot=Nobody'], { encoding: 'utf8' });
    assert.equal(wrong.status, 1);
    const nothing = spawnSync(process.execPath, [PRINT, `--run=${root}`], { encoding: 'utf8' });
    assert.equal(nothing.status, 1);
    assert.match(nothing.stderr, /holds no trace of a run/);
    assert.match(print(...runsSince(root, 'Bot', at(0))), /\| {2}\| Bot \| Bot \|/, 'run folders by themselves stand side by side');
    assert.match(wrong.stderr, /No runs of Nobody .* There are runs of: Bot, Earlier/);
    assert.equal(runsSince(root, 'Bot', at(30)).length, 1);
    assert.equal(runsSince(root, 'Bot', at(29)).length, 2, 'one that began before and was still going then');
    assert.equal(runsSince(root, 'Bot', at(61)).length, 0);
    writeRun(root, { bot: 'Quiet', events: [] });
    assert.equal(runsSince(root, 'Quiet', at(1)).length, 0, 'one that wrote nothing');
});
