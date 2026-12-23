// SPDX-License-Identifier: CC0-1.0
// A server that answers, and that the bot can't speak to, is refused with the reason: no agent is made or started
// for it, and whoever asked (the page, or main.js) is told why.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import test, { after } from 'node:test';
import mc from 'minecraft-protocol';
import { io } from 'socket.io-client';
import { getIO, getServer as getMindServer } from '../src/mindcraft/mindserver.js';
import { createAgent, destroyAgent, init } from '../src/mindcraft/mindcraft.js';
import { AgentProcess } from '../src/process/agent_process.js';

const latest = mc.supportedVersions.at(-1);
const unknown = `${latest}.9`;

after(() => new Promise(resolve => getIO().close(resolve)));

/** The answer of the first try the server was reached in: a very busy machine can miss the ping's one second. */
async function reached(act) {
    let answer;
    for (let i = 0; i < 20 && answer?.success !== false; i++) answer = await act();
    return answer;
}

test('an agent is not made or started for a server on a version the bot can\'t speak', { timeout: 60000 }, async t => {
    for (const method of ['log', 'warn', 'error']) t.mock.method(console, method, () => {});
    const server = mc.createServer({
        host: '127.0.0.1', port: 0, version: '1.21.11', 'online-mode': false,
        beforePing: response => {
            response.version = { name: `Paper ${unknown}`, protocol: 99999 };
            return response;
        },
    });
    await once(server, 'listening');
    t.after(() => server.close());
    const port = server.socketServer.address().port;

    delete process.env.MINDCRAFT_CONTROL_TOKEN;
    delete process.env.MINDCRAFT_BIND_HOST;
    await init(false, 0, false);
    const starts = t.mock.method(AgentProcess.prototype, 'start', () => {});
    const page = io('http://127.0.0.1:' + getMindServer().address().port, { transports: ['websocket'], reconnection: false });
    t.after(() => page.close());
    await once(page, 'connect');
    const ask = (...args) => page.timeout(20000).emitWithAck(...args);
    const reason = new RegExp(`version ${unknown.replaceAll('.', '\\.')} is unsupported`);

    for (const minecraft_version of ['auto', null, latest]) {
        const name = 'Refused';
        const made = await reached(async () => {
            destroyAgent(name);
            return await createAgent({ host: '127.0.0.1', port, minecraft_version, profile: { name } });
        });
        assert.equal(made.success, false, `made with ${minecraft_version}`);
        assert.match(made.error, reason);
    }

    // one that is there already, stopped: Connect on its card says why it doesn't come
    const name = 'RefusedLater';
    await createAgent({ host: '127.0.0.1', port, minecraft_version: latest, profile: { name } }, { start: false });
    t.after(() => destroyAgent(name));
    const before = starts.mock.callCount();
    const started = await reached(() => ask('start-agent', name));
    assert.equal(started.success, false);
    assert.match(started.error, reason);
    assert.ok(starts.mock.callCount() - before < 20, 'the refused start started no process');

    // one started from the settings file: nobody is at a form to be told, so it is on the page, stopped, and
    // Connect there tries again
    const kept = 'RefusedAtStart';
    t.after(() => destroyAgent(kept));
    const listed = async () => (await ask('get-settings', kept)).settings;
    const first = await reached(async () => {
        destroyAgent(kept);
        return await createAgent({ host: '127.0.0.1', port, minecraft_version: 'auto', profile: { name: kept } }, { keep: true });
    });
    assert.equal(first.success, false);
    assert.match(first.error, reason);
    assert.equal((await listed()).minecraft_version, 'auto', 'it is listed as it was set');
    const tried = starts.mock.callCount();
    const again = await reached(() => ask('start-agent', kept));
    assert.equal(again.success, false);
    assert.match(again.error, reason);
    assert.ok(starts.mock.callCount() - tried < 20, 'nor did Connect on it');
});
