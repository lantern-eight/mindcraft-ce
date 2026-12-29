// SPDX-License-Identifier: CC0-1.0
// Whose web pages the MindServer answers: its own, and no other page that is open in the same browser. Real requests to
// a MindServer on a port of its own, with the headers a browser sends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import path from 'node:path';
import { io as connect } from 'socket.io-client';
import { isAllowedRequest, mayView, viewKeyFor } from '../src/mindcraft/security.js';
import { tempDir } from './helpers/temp_dir.js';

const TOKEN = 'test-control-token-123';
const saved = { token: process.env.MINDCRAFT_CONTROL_TOKEN, host: process.env.MINDCRAFT_BIND_HOST };
test.after(() => {
    if (saved.token === undefined) delete process.env.MINDCRAFT_CONTROL_TOKEN; else process.env.MINDCRAFT_CONTROL_TOKEN = saved.token;
    if (saved.host === undefined) delete process.env.MINDCRAFT_BIND_HOST; else process.env.MINDCRAFT_BIND_HOST = saved.host;
});
delete process.env.MINDCRAFT_CONTROL_TOKEN;
delete process.env.MINDCRAFT_BIND_HOST;
const { createMindServer, closeMindServer } = await import('../src/mindcraft/mindserver.js');

/** Starts a MindServer for one test and gives its port. `warned` gathers what it says of refused pages. */
async function start(t, { token = null, bind = null } = {}) {
    if (token) process.env.MINDCRAFT_CONTROL_TOKEN = token; else delete process.env.MINDCRAFT_CONTROL_TOKEN;
    if (bind) process.env.MINDCRAFT_BIND_HOST = bind; else delete process.env.MINDCRAFT_BIND_HOST;
    const warned = [];
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'warn', (...words) => warned.push(words.join(' ')));
    const dir = tempDir('mindserver-origin-');
    const server = createMindServer(false, 0, { bots_dir: path.join(dir, 'bots'), sessions_dir: path.join(dir, 'sessions') });
    if (!server.listening) await once(server, 'listening');
    t.after(closeMindServer);
    return { port: server.address().port, warned };
}

const ask = (port, route, headers) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: route, headers }, response => { response.resume(); resolve(response); }).once('error', reject);
});
const get = async (port, route, headers) => (await ask(port, route, headers)).statusCode;

/** Whether a socket with these headers gets in and may give orders: true, or why not. */
async function getsIn(t, port, headers, options = {}) {
    // The client sends a Host of its own when it polls, so what a browser would send first is sent by hand.
    if (headers.Host && options.transports?.[0] === 'polling') {
        const status = await get(port, '/socket.io/?EIO=4&transport=polling', headers);
        return status === 200 ? true : `status ${status}`;
    }
    const socket = connect(`http://127.0.0.1:${port}`, { transports: ['websocket'], reconnection: false, forceNew: true, extraHeaders: headers, ...options });
    t.after(() => socket.disconnect());
    const refused = await new Promise(resolve => {
        socket.once('connect', () => resolve(null));
        socket.once('connect_error', error => resolve(error.message));
    });
    if (refused) return refused;
    const answer = await socket.timeout(5000).emitWithAck('get-sessions');
    return answer.error ?? true;
}

for (const transport of ['websocket', 'polling']) {
    test(`a page from elsewhere gets no socket (${transport})`, async t => {
        const { port } = await start(t);
        const options = { transports: [transport] };
        for (const origin of ['https://evil.example', 'http://localhost:1', `http://127.0.0.1.evil.example:${port}`, 'null', 'file://']) {
            assert.notEqual(await getsIn(t, port, { Origin: origin }, options), true, origin);
        }
    });

    test(`the MindServer's own page gets one, by whichever of its names it was opened (${transport})`, async t => {
        const { port } = await start(t);
        for (const name of ['localhost', '127.0.0.1', '[::1]', 'LOCALHOST']) {
            const host = `${name}:${port}`;
            assert.equal(await getsIn(t, port, { Host: host, Origin: `http://${host.toLowerCase()}` }, { transports: [transport] }), true, name);
        }
    });

    test(`a bot's process or a script, which names no page, gets one as ever (${transport})`, async t => {
        const { port } = await start(t);
        assert.equal(await getsIn(t, port, {}, { transports: [transport] }), true);
    });

    test(`another site's name that leads to this computer is not the MindServer's (${transport})`, async t => {
        const { port } = await start(t);
        const host = `evil.example:${port}`;
        assert.notEqual(await getsIn(t, port, { Host: host, Origin: `http://${host}` }, { transports: [transport] }), true);
        // A browser names no origin when a page asks the site it came from for something.
        assert.notEqual(await getsIn(t, port, { Host: host }, { transports: [transport] }), true);
    });
}

test('a name of the computer, or a reverse proxy, is let in where a token guards the MindServer', async t => {
    const { port } = await start(t, { token: TOKEN, bind: '0.0.0.0' });
    const cookie = { Cookie: `mindcraft_control=${TOKEN}` };
    for (const [host, origin] of [
        [`192.0.2.7:${port}`, `http://192.0.2.7:${port}`],
        [`games-room.local:${port}`, `http://games-room.local:${port}`],
        ['bots.example.com', 'https://bots.example.com'], // the proxy speaks TLS to the browser, and not to the MindServer
        ['bots.example.com:443', 'https://bots.example.com'],
    ]) assert.equal(await getsIn(t, port, { Host: host, Origin: origin, ...cookie }), true, host);
    // A sibling of the page's site is sent along with the cookie.
    assert.notEqual(await getsIn(t, port, { Host: 'bots.example.com', Origin: 'https://other.example.com', ...cookie }), true);
    // The token is asked for as ever.
    assert.match(await getsIn(t, port, { Host: 'bots.example.com', Origin: 'https://bots.example.com' }), /Unauthorized/);
});

test('the pages and files follow the same rule', async t => {
    const { port } = await start(t);
    for (const route of ['/', '/settings_spec.json', '/history.html', '/assets/hud/none.png']) {
        assert.equal(await get(port, route, { Host: `evil.example:${port}` }), 403, route);
        assert.equal(await get(port, route, { Origin: 'https://evil.example' }), 403, route);
        assert.notEqual(await get(port, route, {}), 403, route);
    }
});

test('no page of another site can show the MindServer in a frame', async t => {
    const { port } = await start(t);
    for (const route of ['/', '/history.html', '/settings_spec.json']) {
        const { headers } = await ask(port, route, {});
        assert.deepEqual([headers['content-security-policy'], headers['x-frame-options']], ["frame-ancestors 'self'", 'SAMEORIGIN'], route);
    }
});

test('a bot\'s view is shown under the same rules, and with a token to a browser that has it', () => {
    const page = { host: 'localhost:3000', origin: 'http://localhost:3000' }, key = viewKeyFor(TOKEN);
    assert.equal(mayView(page, null), true);
    assert.equal(mayView({ host: 'localhost:3000' }, null), true, 'the frame in the MindServer\'s page names no origin');
    for (const headers of [{ host: 'evil.example:3000' }, { host: '192.0.2.7:3000' }, { ...page, origin: 'https://evil.example' }, { ...page, origin: 'http://localhost:8080' }])
        assert.equal(mayView(headers, null), false, JSON.stringify(headers));
    const cookie = value => ({ cookie: `theme=dark; mindcraft_control=${encodeURIComponent(value)}` });
    assert.equal(mayView({ ...page, ...cookie(TOKEN) }, key), true);
    assert.equal(mayView({ host: 'games-room.local:3000', ...cookie(TOKEN) }, key), true);
    assert.equal(mayView({ host: 'localhost:3000', origin: 'https://evil.example', ...cookie(TOKEN) }, key), false);
    for (const headers of [page, { ...page, ...cookie('') }, { ...page, ...cookie('another-token') }, { ...page, ...cookie(key) }]) assert.equal(mayView(headers, key), false, JSON.stringify(headers));
    assert.equal(viewKeyFor(' '), null);
    assert.doesNotMatch(key, new RegExp(TOKEN));
});

test('a refused page is told of once, with what to look at', async t => {
    const { port, warned } = await start(t);
    for (let i = 0; i < 3; i++) await getsIn(t, port, { Origin: 'https://evil.example' });
    await get(port, '/', { Host: `evil.example:${port}` });
    const told = warned.filter(text => /refused/i.test(text));
    assert.equal(told.length, 2, told.join('\n'));
    assert.match(told[0], /page "https:\/\/evil\.example".*127\.0\.0\.1/);
    assert.match(told[1], /"evil\.example:\d+"/);
});

test('what is no address at all is refused', () => {
    const host = 'localhost:8080';
    for (const origin of ['null', 'not an address', 'http://', 'file:///page.html', 'http://localhost']) {
        assert.equal(isAllowedRequest({ host, origin }), false, origin);
    }
    assert.equal(isAllowedRequest({ origin: 'http://localhost:8080' }), false);
    assert.equal(isAllowedRequest({}, { loopbackOnly: true }), false);
    assert.equal(isAllowedRequest({ host: 'localhost.evil.example' }, { loopbackOnly: true }), false);
    assert.equal(isAllowedRequest({ host }, { loopbackOnly: true }), true);
});
