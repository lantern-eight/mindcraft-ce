// SPDX-License-Identifier: CC0-1.0
// What a long play (tests/live/long_play.js) counts and leaves behind. Stand-ins for the server: no game, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { playFolder } from '../src/agent/run_log/play.js';
import { heldFiles } from './helpers/bedrock_server.js';
import { Idle, PlayFolder, savedPlay, Spending } from './helpers/long_play.js';
import { tempDir } from './helpers/temp_dir.js';
import { releaseOnExit } from './helpers/test_servers.js';
import { pruneTestWorlds } from './helpers/test_worlds.js';

const put = (file, text) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, text); };
const saveWorld = text => async dir => { await Promise.resolve(); put(path.join(dir, 'level.dat'), text); };

/** Runs in a checkout of its own: a play's folder is made beside `bots/` and `training/`. */
async function inCheckout(fn) {
    const before = process.cwd(), dir = tempDir('long-play-');
    process.chdir(dir);
    try { await fn(dir); } finally { process.chdir(before); }
}

test('what a bot spent is counted over its restarts, and a request without a price as a cent', () => {
    const spending = new Spending();
    assert.equal(spending.count(undefined), 0);
    assert.equal(spending.count({ session_cost_usd: 0.5, unpriced_calls: 0 }), 0.5);
    assert.equal(spending.count({ session_cost_usd: 0.5, unpriced_calls: 2 }), 0.52);
    assert.equal(spending.count(null), 0.52, 'nothing heard of it for a moment');
    assert.equal(spending.count({ session_cost_usd: 0.1 }).toFixed(2), '0.62', 'it started again, and counts from nothing');
});

test('a bot with nothing to do is told to go on, after a while and not at once again', () => {
    const idle = new Idle(60_000);
    assert.equal(idle.look(false, 0), false);
    assert.equal(idle.look(false, 59_000), false);
    assert.equal(idle.look(false, 60_000), true);
    assert.equal(idle.look(false, 61_000), false);
    assert.equal(idle.look(true, 100_000), false);
    assert.equal(idle.look(false, 130_000), false, 'a job in between starts the wait again');
    const never = new Idle(0);
    assert.deepEqual([never.look(false, 0), never.look(false, 1e9)], [false, false]);
});

test('a play begins with nothing from outside it, and the bot\'s own folder is back afterwards', () => inCheckout(async () => {
    put('bots/Andy/memory.json', 'from before');
    const folder = new PlayFolder('plays/one', { edition: 'java', seed: '1' }, [{ name: 'Andy' }]);
    folder.lend();
    assert.ok(!existsSync('bots/Andy'));
    put('bots/Andy/memory.json', 'half way');
    put('bots/Andy/output.log', 'a lot');
    await folder.save(30, saveWorld('world at 30'));
    put('bots/Andy/memory.json', 'at the end');
    folder.takeBack();
    folder.play.players[0].spentUsd = 0.25;
    folder.end('the time was up');
    assert.equal(readFileSync('bots/Andy/memory.json', 'utf8'), 'from before');
    assert.equal(readFileSync('plays/one/bots/Andy/memory.json', 'utf8'), 'at the end');
    assert.ok(!existsSync('plays/one/bots-before'));
    assert.equal(readFileSync('plays/one/saves/0030/bots/Andy/memory.json', 'utf8'), 'half way');
    assert.ok(!existsSync('plays/one/saves/0030/bots/Andy/output.log'));
    const play = JSON.parse(readFileSync('plays/one/play.json', 'utf8'));
    assert.deepEqual([play.ended, play.players[0].spentUsd, play.saves.map(({ minute, dir }) => [minute, dir])], ['the time was up', 0.25, [[30, path.join('saves', '0030')]]]);
}));

test('a play that broke before its bot had a folder leaves the bot\'s own where it is', () => inCheckout(() => {
    put('bots/Andy/memory.json', 'from before');
    const folder = new PlayFolder('plays/one', { edition: 'java' }, [{ name: 'Andy' }]);
    folder.takeBack();
    folder.end('it broke: no server');
    assert.equal(readFileSync('bots/Andy/memory.json', 'utf8'), 'from before');
    assert.ok(!existsSync('plays/one/bots'));
}));

test('a save that fails leaves nothing that looks like one', () => inCheckout(async () => {
    const folder = new PlayFolder('plays/one', { edition: 'java' }, [{ name: 'Andy' }]);
    await assert.rejects(folder.save(30, async dir => { await saveWorld('half')(dir); throw new Error('the disk is full'); }), /disk is full/);
    assert.deepEqual(readdirSync('plays/one/saves'), []);
    assert.deepEqual(folder.play.saves, []);
}));

test('a play is gone on from any of its saves or from its end, with what the bot knew then', () => inCheckout(async () => {
    const folder = new PlayFolder('plays/one', { edition: 'bedrock', seed: '7' }, [{ name: 'Andy' }]);
    put('plays/one/profile-Andy.json', '{}');
    folder.lend();
    put('bots/Andy/memory.json', 'half way');
    await folder.save(30, saveWorld('w'));
    folder.takeBack();
    assert.throws(() => savedPlay('plays/one'), /neither a long play's folder with its world nor one of its saves/, 'it has no world of its end yet');
    await saveWorld('w')('plays/one/world');
    folder.end('the time was up');
    assert.equal(savedPlay('plays/one').world, path.join('plays', 'one', 'world'));
    const saved = savedPlay('plays/one/saves/0030');
    assert.deepEqual([saved.play.edition, saved.play.seed, saved.world], ['bedrock', '7', path.join('plays', 'one', 'saves', '0030', 'world')]);
    assert.equal(path.normalize(saved.players[0].profile), path.join('plays', 'one', 'profile-Andy.json'));
    new PlayFolder('plays/two', { edition: 'bedrock' }, [{ name: 'Andy' }]).lend({ Andy: saved.players[0].bot });
    assert.equal(readFileSync('bots/Andy/memory.json', 'utf8'), 'half way');
}));

test('the runs a bot began while it played are the play\'s, for its scorecard', () => inCheckout(() => {
    const run = (at, id) => { const dir = `training/Andy/${new Date(at).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')}-${id}`; put(`${dir}/manifest.json`, '{}'); return path.normalize(dir); };
    run(Date.now() - 60_000, 'aaaa');
    const folder = new PlayFolder('plays/one', { edition: 'java' }, [{ name: 'Andy' }]);
    const mine = [run(Date.now() + 1000, 'bbbb'), run(Date.now() + 2000, 'cccc')];
    folder.play.players[0].nudges.push(5);
    folder.end('the time was up');
    assert.deepEqual(playFolder('plays/one'), [{ runs: mine, label: null, nudges: [5], world: null }]);
}));

test('several bots in one world each have their own folder, runs and nudges', () => inCheckout(async () => {
    put('bots/Bea/memory.json', 'from before');
    const folder = new PlayFolder('plays/one', { edition: 'java' }, [{ name: 'Andy', label: 'A' }, { name: 'Bea', label: 'B' }]);
    folder.lend();
    for (const name of ['Andy', 'Bea']) {
        put(`bots/${name}/memory.json`, `${name} half way`);
        put(`training/${name}/${new Date(Date.now() + 1000).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')}-aaaa/manifest.json`, '{}');
        put(`plays/one/profile-${name}.json`, '{}');
    }
    await folder.save(30, saveWorld('w'));
    folder.play.players[1].nudges.push(7);
    folder.takeBack();
    folder.end('the time was up');
    assert.equal(readFileSync('bots/Bea/memory.json', 'utf8'), 'from before');
    assert.ok(!existsSync('bots/Andy'));
    assert.deepEqual(playFolder('plays/one').map(({ runs, label, nudges }) => [runs.length, label, nudges]), [[1, 'A', []], [1, 'B', [7]]]);
    const { players } = savedPlay('plays/one/saves/0030');
    assert.deepEqual(players.map(({ name, bot, profile }) => [name, readFileSync(path.join(bot, 'memory.json'), 'utf8'), path.basename(profile)]),
        [['Andy', 'Andy half way', 'profile-Andy.json'], ['Bea', 'Bea half way', 'profile-Bea.json']]);
    folder.play.endedAt = null;
    folder.write();
    assert.throws(() => new PlayFolder('plays/two', { edition: 'java' }, [{ name: 'Cid' }, { name: 'Bea' }]), /Bea is playing already, in one/);
}));

test('a play left by 3.9.0, with its one bot written straight into it, is read as before', () => inCheckout(async () => {
    put('training/Andy/20260131-180000-aaaa/manifest.json', '{}');
    put('plays/old/play.json', JSON.stringify({ name: 'Andy', label: 'Then', edition: 'java', seed: '7', runs: ['training/Andy/20260131-180000-aaaa'], nudges: [5], endedAt: 'then' }));
    put('plays/old/profile-Andy.json', '{}');
    put('plays/old/saves/0030/bot/memory.json', 'half way');
    await saveWorld('w')('plays/old/saves/0030/world');
    assert.deepEqual(playFolder('plays/old'), [{ runs: ['training/Andy/20260131-180000-aaaa'], label: 'Then', nudges: [5], world: null }]);
    const [player] = savedPlay('plays/old/saves/0030').players;
    assert.deepEqual([player.name, player.label, path.normalize(player.bot)], ['Andy', 'Then', path.join('plays', 'old', 'saves', '0030', 'bot')]);
}));

test('two plays of one bot at once are refused, and one that was killed is not in the way', () => inCheckout(() => {
    const first = new PlayFolder('plays/one', { edition: 'java' }, [{ name: 'Andy' }]);
    assert.throws(() => new PlayFolder('plays/two', { edition: 'java' }, [{ name: 'Andy' }]), /Andy is playing already, in one/);
    assert.doesNotThrow(() => new PlayFolder('plays/three', { edition: 'java' }, [{ name: 'Bea' }]));
    first.play.process.pid = 2 ** 22 + 1; // no process has this number
    first.write();
    assert.doesNotThrow(() => new PlayFolder('plays/four', { edition: 'java' }, [{ name: 'Andy' }]));
}));

test('a held Bedrock world says which files are its save, and how much of each', () => {
    const said = `[2026-01-31 04:32:04:414 INFO] Saving...
[2026-01-31 04:32:04:434 INFO] Data saved. Files are now ready to be copied.
bot-test/db/CURRENT:16, bot-test/db/000003.log:575, bot-test/level.dat:3052
[2026-01-31 04:32:05:739 INFO] Changes to the world are resumed.`;
    assert.deepEqual([...heldFiles(said)], [['db/CURRENT', 16], ['db/000003.log', 575], ['level.dat', 3052]]);
    assert.equal(heldFiles('[INFO] A previous save has not been completed.'), null);
    assert.equal(heldFiles(''), null);
});

test('a world whose server is still played on is not cleared away, however long it has been', () => {
    const root = tempDir('worlds-'), old = Date.now() - 5 * 3_600_000;
    const played = path.join(root, `agent-verification-${old}-25001`), left = path.join(root, `agent-verification-${old}-25002`);
    for (const dir of [played, left]) put(path.join(dir, 'world/level.dat'), 'w');
    const server = { pid: process.pid, exitCode: 0, signalCode: null, spawnargs: [], once() {} };
    releaseOnExit(server, played);
    assert.deepEqual(pruneTestWorlds({ root, env: {} }), [left]);
    assert.ok(existsSync(path.join(played, 'world/level.dat')));
});
