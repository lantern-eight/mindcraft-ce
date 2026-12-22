import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import mc from 'minecraft-protocol';
import minecraftData from 'minecraft-data';
import { io } from 'socket.io-client';
import { followEdition } from '../src/agent/bedrock/connect.js';
import { getServer } from '../src/mindcraft/mcserver.js';
import { getIO, getServer as getMindServer } from '../src/mindcraft/mindserver.js';
import { createAgent, destroyAgent, getAgentProcess, init } from '../src/mindcraft/mindcraft.js';
import { AgentProcess } from '../src/process/agent_process.js';

// The server is this process's own and always answers, so a ping waits for its answer however busy the machine is.
const WAIT = 60000;
const ask = (host, port, version) => getServer(host, port, version, WAIT);

test('proxy ping metadata does not override the explicit client version', { timeout: WAIT }, async t => {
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
    assert.equal((await ask(host, port, 'auto')).version, '1.21.11');
    assert.equal((await ask(host, port, '1.21.11')).version, '1.21.11');

    advertised = '1.19.1';
    await assert.rejects(ask(host, port, '1.21.11'), /version is incorrect/);
    advertised = 'Proxy';
    assert.equal((await ask(host, port, '1.21.11')).version, null);
    await assert.rejects(ask(host, port, 'auto'), /could not be determined/);

    // A backend version the client can't speak, as a proxy in front of a newer server reports it. Fork hook:
    // a version nothing supports, since this fork supports 26.3 and 26.4.
    advertised = '99.1';
    assert.equal((await ask(host, port, '1.21.11')).version, '99.1');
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
    const result = await client.timeout(WAIT).emitWithAck('get-settings', name);
    assert.equal(result.settings.minecraft_version, '1.21.11');
});

test('a server on a patch release the client cannot play is refused, whichever way the version was chosen', { timeout: WAIT }, async t => {
    const latest = mc.supportedVersions.at(-1);
    let advertised = latest;
    let protocol = null; // the server's own, unless a test says another
    const server = mc.createServer({
        host: '127.0.0.1',
        port: 0,
        version: '1.21.11',
        'online-mode': false,
        beforePing: response => {
            response.version.name = advertised;
            if (protocol !== null) response.version.protocol = protocol;
            return response;
        },
    });
    await once(server, 'listening');
    t.after(() => server.close());
    const host = '127.0.0.1';
    const port = server.socketServer.address().port;
    assert.equal((await ask(host, port, 'auto')).version, latest);
    // A patch release the data has speaks a protocol the client knows.
    advertised = '26.1.2';
    assert.equal((await ask(host, port, 'auto')).version, '26.1.2');
    // One it has not may speak its own, as 26.4.1 does: the bot would only be turned away at login. That holds
    // for "auto", for the version an edition stands for, and for either version set by hand.
    advertised = `${latest}.9`;
    protocol = 99999;
    const named = error => error.message.includes(`version ${latest}.9 is unsupported`)
        && error.message.includes(`A ${latest} server works`) && error.refused === true;
    assert.equal(followEdition({ minecraft_edition: 'java' }).minecraft_version, latest);
    for (const version of ['auto', latest, `${latest}.9`, '1.21.11'])
        await assert.rejects(ask(host, port, version), named, version);
    // Behind a proxy or a plugin that translates, the same name comes with the client's own protocol number.
    protocol = minecraftData(latest).version.version;
    assert.equal((await ask(host, port, latest)).version, `${latest}.9`);
    // "auto" can't take the version from that name, but nothing says the bot would be turned away.
    await assert.rejects(ask(host, port, 'auto'), error => /is unsupported/.test(error.message) && error.refused === false);
    // 26.4.1 is in the game data, by name and protocol alone: knowing of a version is not speaking it.
    advertised = '26.4.1';
    protocol = minecraftData.versionsByMinecraftVersion.pc['26.4.1'].version;
    assert.ok(!mc.supportedVersions.some(v => minecraftData.versionsByMinecraftVersion.pc[v]?.version === protocol), 'a protocol of its own');
    for (const version of ['auto', '26.4', '26.4.1'])
        await assert.rejects(ask(host, port, version), error => /version 26\.4\.1 is unsupported/.test(error.message) && error.refused === true, version);
    // A version nobody knows, with a protocol nobody knows: "auto" has nothing to go by.
    advertised = '99.1';
    protocol = 99999;
    await assert.rejects(ask(host, port, 'auto'), error => /version 99\.1 is unsupported/.test(error.message) && error.refused === true);
});
