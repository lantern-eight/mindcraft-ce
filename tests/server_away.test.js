// SPDX-License-Identifier: CC0-1.0
// A game server that is away: what counts as one, and how a bot waits for it. A crash of the bot's own, or a server that
// turned it away for good, is still given up on after a few tries (agent_process_restart.test.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Agent } from '../src/agent/agent.js';
import { handleDisconnection } from '../src/agent/connection_handler.js';
import { AgentProcess, SERVER_WAIT_LIMIT_MS, getServerWaitDelay, pipeOutput } from '../src/process/agent_process.js';
import { SERVER_AWAY } from '../src/process/exit_codes.js';
import { tempDir } from './helpers/temp_dir.js';

const TRIES = [1, 2, 4, 8, 10, 30, 60, 120, 240, 300, 300]; // seconds before each

/** An AgentProcess whose processes are stand-ins. `end(code)` ends the one that runs, `wait(s)` lets time pass. */
function waiting(t) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const said = [];
    for (const method of ['log', 'warn', 'error']) t.mock.method(console, method, (...words) => said.push(words.join(' ')));
    const agent = new AgentProcess('Andy', 0, 'token'), children = [], starts = [];
    Object.assign(agent, { pipeOutput() {}, startWatchdog() {}, logoutAgent() {} });
    agent.spawnProcess = (_node, args) => {
        starts.push(args);
        const child = Object.assign(new EventEmitter(), { pid: 1, exitCode: null, signalCode: null, kill(signal) { this.signal = signal; } });
        children.push(child);
        return child;
    };
    return {
        agent, children, starts, said,
        end(code) { const child = children.at(-1); child.exitCode = code; child.emit('exit', code, null); },
        wait: seconds => t.mock.timers.tick(seconds * 1000),
    };
}

/** Has every try find the server away until no other is made: the seconds before each. `trying` is how long one takes. */
function waitsUntilItGivesUp({ agent, children, end, wait }, trying = 0) {
    const waits = [];
    for (let tries = children.length; tries < 200; tries++) {
        wait(trying);
        end(SERVER_AWAY);
        let seconds = 0;
        for (; children.length === tries && seconds < 7200; seconds++) wait(1);
        if (children.length === tries) return waits;
        waits.push(seconds);
        assert.equal(agent.running, true);
    }
    assert.fail('it never gave up');
}

test('a server that is away is tried again for an hour, at last every five minutes, and then no more', t => {
    const stage = waiting(t), { agent, said } = stage;
    assert.deepEqual(TRIES.map((_, i) => getServerWaitDelay(i + 1) / 1000), TRIES);
    agent.start();
    const waits = waitsUntilItGivesUp(stage);
    assert.deepEqual(waits.slice(0, TRIES.length), TRIES);
    assert.ok(waits.slice(TRIES.length, -1).every(seconds => seconds === 300), waits.join());
    assert.equal(waits.reduce((sum, seconds) => sum + seconds) * 1000, SERVER_WAIT_LIMIT_MS, 'the last try is made on the hour');
    assert.deepEqual([agent.waiting, agent.running], [false, false]);
    assert.equal(said.filter(text => /giving up/.test(text)).length, 1);
    assert.match(said.at(-1), /Andy could not join its Minecraft server for 60 minutes; giving up/);
});

test('the hour is of the clock, however long each try takes', t => {
    const stage = waiting(t), from = Date.now();
    stage.agent.start();
    waitsUntilItGivesUp(stage, 120);
    const took = Date.now() - from - 7200_000; // it was watched for two hours more
    assert.ok(took >= SERVER_WAIT_LIMIT_MS && took <= SERVER_WAIT_LIMIT_MS + 300_000, `${took / 60_000} minutes`);
});

test('the hour starts anew once the bot was in the game, or is started by hand', t => {
    const stage = waiting(t), { agent, children, end, wait } = stage;
    const away = seconds => { for (let past = 0; past < seconds; past += 300) { end(SERVER_AWAY); wait(300); } };
    agent.start();
    for (const seconds of TRIES) { end(SERVER_AWAY); wait(seconds); }
    away(2100);
    agent.joined();
    wait(60);
    end(1); // the server goes away under it
    wait(1);
    const total = () => waitsUntilItGivesUp(stage).reduce((sum, seconds) => sum + seconds) * 1000;
    assert.equal(total(), SERVER_WAIT_LIMIT_MS);
    const before = children.length;
    agent.forceRestart();
    assert.equal(children.length, before + 1);
    assert.equal(total(), SERVER_WAIT_LIMIT_MS);
});

test('that it waits is said once, and again only after it was in the game', t => {
    const { agent, said, end, wait } = waiting(t);
    const waits = () => said.filter(text => /goes on trying/.test(text)).length;
    agent.start();
    for (const seconds of TRIES.slice(0, 5)) { end(SERVER_AWAY); assert.equal(agent.waiting, false); wait(seconds); }
    const before = said.length;
    for (const seconds of TRIES.slice(5)) { end(SERVER_AWAY); assert.equal(agent.waiting, true); wait(seconds); }
    assert.equal(waits(), 1);
    assert.equal(said.length, before + 1, said.slice(before).join('\n'));
    agent.joined();
    assert.equal(agent.waiting, false);
    wait(60);
    end(1); // the server goes away under it, and stays away
    wait(1);
    for (const seconds of TRIES.slice(0, 6)) { end(SERVER_AWAY); wait(seconds); }
    assert.equal(waits(), 2);
});

test('a stop ends the waiting at once, between two tries and during one', t => {
    const { agent, children, end, wait } = waiting(t);
    agent.start();
    for (const seconds of TRIES.slice(0, 7)) { end(SERVER_AWAY); wait(seconds); }
    end(SERVER_AWAY);
    agent.stop();
    assert.equal(agent.waiting, false);
    wait(1000);
    assert.equal(children.length, 8);

    agent.forceRestart(); // asked for by hand, it is quick again
    assert.equal(children.length, 9);
    for (const seconds of TRIES.slice(0, 5)) { end(SERVER_AWAY); wait(seconds); }
    end(SERVER_AWAY);
    assert.equal(agent.waiting, true);
    wait(30);
    agent.stop();
    assert.equal(children.at(-1).signal, 'SIGINT');
    end(SERVER_AWAY);
    assert.equal(agent.waiting, false);
    wait(1000);
    assert.equal(children.length, 15);
});

test('a bot that crashes is given up on, also once its server is back', t => {
    const { agent, children, said, end, wait } = waiting(t);
    agent.start();
    for (const seconds of TRIES) { end(SERVER_AWAY); wait(seconds); }
    const tries = children.length;
    for (const seconds of [1, 2, 4, 8, 10]) { end(1); wait(seconds); }
    end(1);
    wait(1000);
    assert.equal(children.length, tries + 5);
    assert.equal(agent.waiting, false);
    assert.ok(said.some(text => /giving up/.test(text)));
});

test('a start that never reached the server is made again as it was asked for', t => {
    const { agent, starts, end, wait } = waiting(t);
    agent.start(false, 'Build a house.', 3, 'It is spring.');
    end(SERVER_AWAY);
    wait(1);
    end(SERVER_AWAY);
    wait(2);
    assert.deepEqual(starts[2], starts[0]);
    end(1);
    wait(1);
    assert.ok(starts[3].includes('Agent process restarted.'));
});

test('while it waits, what each try prints is kept in the bot\'s log and out of the console', async t => {
    const file = path.join(tempDir('server-away-'), 'output.log');
    const ours = ['no server\n', 'a crash\n', 'starting\n', 'playing\n'], shown = [];
    const write = process.stdout.write.bind(process.stdout); // the test runner's own go this way too
    t.mock.method(process.stdout, 'write', (text, ...rest) => (ours.includes(String(text)) ? Boolean(shown.push(String(text))) : write(text, ...rest)));
    const run = async (quiet, code, say) => {
        const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter() });
        pipeOutput(child, file, quiet);
        say(text => child.stdout.emit('data', Buffer.from(text)));
        child.emit('close', code, null);
        await new Promise(resolve => setTimeout(resolve, 50));
    };
    let quiet = true;
    await run(() => quiet, SERVER_AWAY, print => print('no server\n'));
    assert.deepEqual(shown, []);
    await run(() => quiet, 1, print => print('a crash\n'));
    assert.deepEqual(shown, ['a crash\n'], 'what else goes wrong is shown');
    await run(() => quiet, 0, print => { print('starting\n'); quiet = false; print('playing\n'); });
    assert.deepEqual(shown, ['a crash\n', 'starting\n', 'playing\n'], 'all of it once the bot is in the game');
    t.mock.restoreAll();
    const kept = readFileSync(file, 'utf8');
    for (const text of ['no server', 'a crash', 'starting', 'playing']) assert.ok(kept.includes(text), text);
});

test('what trying again can help is told from what it can\'t', t => {
    t.mock.method(console, 'error', () => {});
    const failed = (code, message = '') => Object.assign(new Error(message), { code });
    for (const reason of [failed('ECONNREFUSED'), failed('ETIMEDOUT', 'connect ETIMEDOUT 192.0.2.1:25565'), failed('EHOSTUNREACH', 'connect EHOSTUNREACH 192.0.2.1'),
        failed('ENOTFOUND', 'getaddrinfo ENOTFOUND mc.example.com'), failed('EAI_AGAIN', 'getaddrinfo EAI_AGAIN mc.example.com'), failed('ECONNRESET', 'read ECONNRESET'), failed('EPIPE', 'write EPIPE'),
        Object.assign(new TypeError('fetch failed'), { cause: failed('ECONNREFUSED') }), new Error('Connect timed out'), 'socketClosed', undefined,
        { translate: 'multiplayer.disconnect.server_shutdown' }, { translate: 'multiplayer.disconnect.server_full' }, 'disconnectionScreen.serverFull', 'Server closed'])
        assert.equal(handleDisconnection('Andy', reason).isFatal, false, String(reason?.message || JSON.stringify(reason)));
    for (const reason of [{ translate: 'multiplayer.disconnect.outdated_client', with: ['26.4'] }, { translate: 'multiplayer.disconnect.banned.reason', with: ['no'] }, 'You are banned from this server',
        { translate: 'multiplayer.disconnect.not_whitelisted' }, new Error('Unsupported server protocol 12: no minecraft-data support'), { translate: 'multiplayer.disconnect.unverified_username' }, 'Bye for now'])
        assert.equal(handleDisconnection('Andy', reason).isFatal, true, String(reason?.message || JSON.stringify(reason)));
});

test('a bot that was never let in ends with the code of a server that is away', async t => {
    t.mock.method(console, 'error', () => {});
    /** The code an agent leaves with after this. */
    const leaves = async (joined, ...how) => {
        const agent = Object.assign(new Agent(), { name: 'Andy', joined });
        const codes = [];
        agent.exit = code => { codes.push(code); };
        for (const step of how) await step(agent);
        assert.equal(codes.length, 1);
        return codes[0];
    };
    const ends = (event, reason) => agent => agent.onDisconnect(event, reason);
    const error = message => agent => { agent.connection_error = new Error(message); };
    assert.equal(await leaves(false, ends('Error', new Error('connect ECONNREFUSED'))), SERVER_AWAY);
    assert.equal(await leaves(false, ends('Disconnected', undefined)), SERVER_AWAY);
    assert.equal(await leaves(false, ends('Disconnected', 'socketClosed')), SERVER_AWAY);
    assert.equal(await leaves(false, error('Unsupported server protocol 12'), ends('Disconnected', undefined)), 1);
    assert.equal(await leaves(false, ends('Kicked', 'You are banned from this server')), 1);
    // Once in the game its end counts as any other: a server that is gone is found out by the next try.
    assert.equal(await leaves(true, ends('Disconnected', 'socketClosed')), 1);
});

test('a bot that is thrown out each time it joins is given up on, however often its server goes away between', t => {
    const { agent, children, end, wait } = waiting(t);
    agent.start();
    for (const seconds of TRIES.slice(0, 5)) {
        agent.joined();
        end(1);
        wait(seconds);
        end(SERVER_AWAY);
        wait(1);
    }
    const tries = children.length;
    agent.joined();
    end(1);
    wait(1000);
    assert.equal(children.length, tries);
});
