// SPDX-License-Identifier: CC0-1.0
// A Java test server goes with the script that started it (tests/helpers/test_servers.js). Stand-in processes play
// the server and its script; no Minecraft server is started.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import path from 'node:path';
import { alive, assertPortFree, pruneLeftoverServers, releaseOnExit } from './helpers/test_servers.js';

/** A process that looks like a server jar to `ps`: it runs until killed, with `-jar` on its command line. */
function standInServer() {
    return spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '--', '-jar', 'server.jar'], { stdio: 'ignore' });
}

/** The pid of a process that has come and gone. */
function deadPid() {
    return spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' }).stdout.trim() * 1;
}

function worldWith(root, name, note) {
    const dir = path.join(root, name);
    mkdirSync(dir, { recursive: true });
    if (note) writeFileSync(path.join(dir, 'test-server.json'), JSON.stringify(note));
    return dir;
}

test('a server whose script is gone is killed, and its note cleared', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'test-servers-'));
    const server = standInServer();
    const dir = worldWith(root, 'agent-verification-1', { server: server.pid, owner: deadPid(), host: hostname() });
    await new Promise(resolve => setTimeout(resolve, 200));
    const exited = once(server, 'exit'); // listened for first: the cleanup waits until the server is gone
    assert.deepEqual(await pruneLeftoverServers({ root }), [server.pid]);
    await exited;
    assert.equal(existsSync(path.join(dir, 'test-server.json')), false);
});

test("a server whose script still runs, or another machine's, is left alone", async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'test-servers-'));
    const server = standInServer();
    try {
        worldWith(root, 'mine', { server: server.pid, owner: process.pid, host: hostname() });
        worldWith(root, 'elsewhere', { server: server.pid, owner: deadPid(), host: `${hostname()}-not` });
        worldWith(root, 'no-note');
        assert.deepEqual(await pruneLeftoverServers({ root }), []);
        assert.ok(alive(server.pid));
    } finally {
        server.kill('SIGKILL');
    }
});

test('a pid that now belongs to something other than a server jar is not killed', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'test-servers-'));
    const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    try {
        worldWith(root, 'reused', { server: other.pid, owner: deadPid(), host: hostname() });
        assert.deepEqual(await pruneLeftoverServers({ root }), []);
        assert.ok(alive(other.pid));
    } finally {
        other.kill('SIGKILL');
    }
});

test('a server is noted in its folder, and killed when its script exits without stopping it', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'test-servers-'));
    // A script that starts a stand-in server, ties it to itself and exits at once.
    const script = `
        import { spawn } from 'node:child_process';
        import { releaseOnExit } from ${JSON.stringify(path.resolve('tests/helpers/test_servers.js'))};
        const server = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '--', '-jar', 'x'], { stdio: 'ignore' });
        releaseOnExit(server, ${JSON.stringify(root)});
        console.log(server.pid);
        process.exit(0);`;
    const ran = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
    const pid = Number(ran.stdout.trim());
    assert.ok(pid > 0, ran.stderr);
    assert.equal(JSON.parse(readFileSync(path.join(root, 'test-server.json'), 'utf8')).server, pid);
    await new Promise(resolve => setTimeout(resolve, 300));
    assert.equal(alive(pid), false);
});

test('a port in use says so at once', async () => {
    const holder = createServer();
    await new Promise(resolve => holder.listen(0, '127.0.0.1', resolve));
    const { port } = holder.address();
    try {
        await assert.rejects(assertPortFree(port), new RegExp(`Port ${port} is already in use`));
    } finally {
        holder.close();
    }
    await assertPortFree(port);
});
