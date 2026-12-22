import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import mc from 'minecraft-protocol';
import { io } from 'socket.io-client';
import { getServer, serverInfo } from '../src/mindcraft/mcserver.js';
import { getIO, getServer as getMindServer } from '../src/mindcraft/mindserver.js';
import { createAgent, destroyAgent, getAgentProcess, init } from '../src/mindcraft/mindcraft.js';
import { AgentProcess } from '../src/process/agent_process.js';

test('proxy ping metadata does not override the explicit client version', { timeout: 10000 }, async t => {
    let advertised = '1.21.11';
    const server = mc.createServer({
        host: '127.0.0.1',
        port: 0,
        version: '1.21.11',
        'online-mode': false,
        beforePing: response => {
            response.version.name = advertised;
            return response;
        },
    });
    await once(server, 'listening');
    t.after(() => {
        for (const client of Object.values(server.clients)) {
            client.socket.destroy();
            clearTimeout(client.closeTimer);
        }
        server.close();
    });
    const host = '127.0.0.1';
    const port = server.socketServer.address().port;
    // The first ping of a process pays once for loading the protocol, on both ends here: on a loaded machine that
    // took longer than getServer's second (1.1-1.5 s with eight processes at once), and the test failed at its
    // first lookup. One ping first, given time, so the lookups below are timed as they are in an agent's process.
    assert.ok(await serverInfo(host, port, 10000), 'the warm-up ping is answered');
    assert.equal((await getServer(host, port, 'auto')).version, '1.21.11');
    assert.equal((await getServer(host, port, '1.21.11')).version, '1.21.11');

    advertised = '1.19.1';
    await assert.rejects(getServer(host, port, '1.21.11'), /version is incorrect/);
    advertised = 'Proxy';
    assert.equal((await getServer(host, port, '1.21.11')).version, null);
    await assert.rejects(getServer(host, port, 'auto'), /could not be determined/);

    // A backend version the client can't speak, as a proxy in front of a newer server reports it. Fork hook:
    // a version nothing supports, since this fork supports 26.3 and 26.4.
    advertised = '99.1';
    assert.equal((await getServer(host, port, '1.21.11')).version, '99.1');
    await init(false, 0, false);
    t.after(() => new Promise(resolve => getIO().close(resolve)));
    t.mock.method(AgentProcess.prototype, 'start', () => {});
    const name = 'ProxyTester';
    const agent = await createAgent({ host, port, minecraft_version: '1.21.11', profile: { name } });
    t.after(() => destroyAgent(name));
    assert.equal(agent.success, true);
    const client = io('http://127.0.0.1:' + getMindServer().address().port, {
        auth: { agentToken: getAgentProcess(name).process_token },
        reconnection: false,
    });
    t.after(() => client.close());
    await once(client, 'connect');
    const result = await client.timeout(3000).emitWithAck('get-settings', name);
    assert.equal(result.settings.minecraft_version, '1.21.11');
});

test('a patch release the game data does not know is not taken for the version it follows', { timeout: 10000 }, async t => {
    const latest = mc.supportedVersions.at(-1);
    let advertised = latest;
    const server = mc.createServer({
        host: '127.0.0.1',
        port: 0,
        version: '1.21.11',
        'online-mode': false,
        beforePing: response => {
            response.version.name = advertised;
            return response;
        },
    });
    await once(server, 'listening');
    t.after(() => server.close());
    const host = '127.0.0.1';
    const port = server.socketServer.address().port;
    assert.equal((await getServer(host, port, 'auto')).version, latest);
    // A patch release the data has speaks a protocol the client knows.
    advertised = '26.1.2';
    assert.equal((await getServer(host, port, 'auto')).version, '26.1.2');
    // One it has not may speak its own, as 26.4.1 does: the bot would only be turned away at login.
    advertised = `${latest}.9`;
    await assert.rejects(getServer(host, port, 'auto'), error =>
        error.message.includes(`version ${latest}.9 is unsupported`) && error.message.includes(`A ${latest} server works`));
});
