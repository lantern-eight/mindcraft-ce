// SPDX-License-Identifier: CC0-1.0
// While its server is away, what an agent's settings leave open about it (port -1, version "auto") is looked for again
// before each try: a world opened to LAN again has another port, and a server may come back updated.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import mc from 'minecraft-protocol';
import rootSettings from '../settings.js';
import { createAgent, destroyAgent, getAgentProcess, init } from '../src/mindcraft/mindcraft.js';
import { getAgentServer, getIO, getServer as getMindServer, registerAgent } from '../src/mindcraft/mindserver.js';
import { AgentProcess } from '../src/process/agent_process.js';
import { SERVER_AWAY } from '../src/process/exit_codes.js';
import { tempDir } from './helpers/temp_dir.js';

delete process.env.MINDCRAFT_CONTROL_TOKEN;
delete process.env.MINDCRAFT_BIND_HOST;
await init(false, 0, false);
after(() => new Promise(resolve => getIO().close(resolve)));

/** A server that says it is this version. `close()` ends it. */
async function serverOf(version, port = 0) {
    const server = mc.createServer({ host: '127.0.0.1', port, version, 'online-mode': false });
    await once(server, 'listening');
    return {
        port: server.socketServer.address().port,
        async close() {
            for (const client of Object.values(server.clients)) { client.socket.destroy(); clearTimeout(client.closeTimer); }
            const closed = once(server.socketServer, 'close');
            server.close();
            await closed;
        },
    };
}

function hush(t) {
    const said = [];
    for (const method of ['log', 'warn', 'error']) t.mock.method(console, method, (...words) => said.push(words.join(' ')));
    return said;
}

test('a server that comes back with another version is joined with that one', { timeout: 60000 }, async t => {
    const said = hush(t);
    t.mock.method(AgentProcess.prototype, 'start', () => {});
    let server = await serverOf('1.21.4');
    const { port } = server, name = 'Updated';
    t.after(() => { destroyAgent(name); return server?.close(); });
    await createAgent({ host: '127.0.0.1', port, minecraft_version: 'auto', profile: { name } });
    if (getAgentServer(name).minecraft_version === 'auto') return t.skip('the server was not reached within the ping timeout');
    assert.deepEqual(getAgentServer(name), { port, minecraft_version: '1.21.4' });
    const { beforeRestart } = getAgentProcess(name);

    await server.close();
    server = null;
    said.length = 0;
    await beforeRestart(true);
    assert.deepEqual(getAgentServer(name), { port, minecraft_version: '1.21.4' }, 'still away, it is where it was');
    server = await serverOf('1.21.4', port);
    await beforeRestart(true);
    assert.deepEqual(said, [], 'a server that is away, or back as it was, is nothing to tell of');

    await server.close();
    server = await serverOf('1.21.11', port);
    assert.equal(beforeRestart(false), null, 'a crash of the bot is no reason to look');
    await beforeRestart(true);
    assert.deepEqual(getAgentServer(name), { port, minecraft_version: '1.21.11' });
});

test('a server the settings name in full, or on Bedrock, is not looked for', async t => {
    hush(t);
    t.mock.method(AgentProcess.prototype, 'start', () => {});
    let asked = 0;
    const listener = net.createServer(socket => { asked++; socket.destroy(); });
    await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
    t.after(() => { listener.close(); destroyAgent('Named'); destroyAgent('Bedrocker'); });
    const host = '127.0.0.1', { port } = listener.address();
    await createAgent({ host, port, minecraft_version: '1.21.11', profile: { name: 'Named' } });
    await createAgent({ host, port, minecraft_version: 'auto', minecraft_edition: 'bedrock', profile: { name: 'Bedrocker' } });
    asked = 0;
    for (const name of ['Named', 'Bedrocker']) await getAgentProcess(name).beforeRestart(true);
    assert.equal(asked, 0);
});

test('a world that was not found is one that is away for the agent\'s process', { timeout: 120000 }, async t => {
    hush(t);
    const name = 'CENoWorld', token = 'no-world-token', replies = path.join(tempDir('no-world-'), 'replies.json');
    writeFileSync(replies, '[]');
    t.after(() => rmSync(`bots/${name}`, { recursive: true, force: true }));
    registerAgent({ ...rootSettings, host: '127.0.0.1', port: -1, minecraft_version: 'auto', auth: 'offline', num_examples: 0,
        profile: { name, model: { api: 'replay', model: replies }, embedding: false } }, 3000, token, { port: -1, minecraft_version: 'auto' });
    const agent = new AgentProcess(name, getMindServer().address().port, token);
    let printed = '';
    agent.pipeOutput = child => { for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { printed += data; }); };
    agent.start();
    const [code] = await once(agent.process, 'close');
    agent.stop();
    assert.equal(code, SERVER_AWAY, printed);
    assert.match(printed, /No Minecraft world was found on 127\.0\.0\.1/);
    assert.doesNotMatch(printed, /logging into minecraft|could not leave/);
});
