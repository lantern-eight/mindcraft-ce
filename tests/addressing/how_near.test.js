// SPDX-License-Identifier: CC0-1.0
// How near each bot is to a speaker, as the MindServer gathers it: one table for all who ask, and nobody waited for long.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import path from 'node:path';
import { io as connect } from 'socket.io-client';
import { closeMindServer, createMindServer, registerAgent } from '../../src/mindcraft/mindserver.js';
import { createHowNear } from '../../src/mindcraft/how_near.js';
import { tempDir } from '../helpers/temp_dir.js';

const bot = answer => ({ in_game: true, socket: { timeout: ms => ({ emit: (_event, name, callback) => {
    const late = setTimeout(() => callback(new Error('timeout')), ms);
    answer(name, told => { clearTimeout(late); callback(null, told); });
} }) } });

test('every bot in the game is asked once, and all who ask are told the same', async () => {
    let distance = 0;
    const bots = { Andy: bot((_name, tell) => tell({ spoke: null, distance: ++distance })), Max: bot((_name, tell) => tell({ spoke: 5, distance: null })), Off: { in_game: false, socket: null } };
    const howNear = createHowNear(() => bots, { keptMs: 40 });
    const [one, other] = await Promise.all([howNear('Sam'), howNear('Sam')]);
    assert.deepEqual(one, { Andy: { spoke: null, distance: 1 }, Max: { spoke: 5, distance: null } });
    assert.equal(other, one);
    assert.equal((await howNear('Bob')).Andy.distance, 2, 'of someone else it is asked anew');
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.equal((await howNear('Sam')).Andy.distance, 3, 'and of the same one after a moment');
});

test('a bot that is slow, or answers something else, is told of as null', async () => {
    const howNear = createHowNear(() => ({ Slow: bot(() => {}), Odd: bot((_name, tell) => tell({ spoke: 'yes', distance: Infinity })), Not: bot((_name, tell) => tell('near')) }), { waitMs: 20 });
    assert.deepEqual(await howNear('Sam'), { Slow: null, Odd: { spoke: null, distance: null }, Not: null });
});

const dir = tempDir('how-near-');
const server = createMindServer(false, 0, { bots_dir: path.join(dir, 'bots'), sessions_dir: path.join(dir, 'sessions') });
await once(server, 'listening');
after(closeMindServer);
const join = async (name, token) => {
    const socket = connect(`http://127.0.0.1:${server.address().port}`, { transports: ['websocket'], reconnection: false, auth: { agentToken: token } });
    await once(socket, 'connect');
    after(() => socket.close());
    return socket;
};

test('a bot asks the MindServer, and whoever is no bot of its gets no answer', async () => {
    for (const name of ['Andy', 'Max'])
        registerAgent({ profile: { name, model: 'test-model' }, host: '127.0.0.1', port: 25565, minecraft_version: 'auto', auth: 'offline' }, 3111, `token-${name}`);
    const [andy, max] = [await join('Andy', 'token-Andy'), await join('Max', 'token-Max')];
    for (const [socket, name, distance] of [[andy, 'Andy', 4], [max, 'Max', 9]]) {
        socket.on('how-near', (_speaker, callback) => callback({ spoke: null, distance }));
        socket.emit('login-agent', name);
    }
    await new Promise(resolve => setTimeout(resolve, 100));
    const ask = (socket, ...args) => new Promise(resolve => socket.timeout(300).emit('how-near', ...args, (error, told) => resolve(error ? 'no answer' : told)));
    assert.deepEqual(await ask(andy, 'Sam'), { Andy: { spoke: null, distance: 4 }, Max: { spoke: null, distance: 9 } });
    assert.equal(await ask(andy, { name: 'Sam' }), null, 'no name at all');
    assert.equal(await ask(await join('Eve', 'token-of-nobody'), 'Sam'), 'no answer');
});
