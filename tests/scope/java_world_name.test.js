// SPDX-License-Identifier: CC0-1.0
// What a Java world is called: by the seed's hash where the server sends one, and on 26.4, which sends none, by
// its spawn point and the server's host, so that a world opened to LAN on a new port is still the same world.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import registryFactory from 'prismarine-registry';
import { nameJavaWorld } from '../../src/agent/scope/java_world_name.js';
import { scopeOf } from '../../src/agent/scope/scope.js';

const require = createRequire(import.meta.url);
const spawnAt = (x, y, z) => ({ globalPos: { dimensionName: 'minecraft:overworld', location: { x, y, z } }, yaw: 0, pitch: 0 });

function joined({ host = 'lan-host', port = 51234, login = { worldState: {} }, spawn = spawnAt(-48, 71, 112) } = {}) {
    const bot = { _client: new EventEmitter(), game: { dimension: 'overworld' } };
    nameJavaWorld(bot, { host, port });
    bot._client.emit('login', login);
    if (spawn) bot._client.emit('spawn_position', spawn);
    return bot;
}

test('a seed the server shares is the name, whatever the spawn point', () => {
    assert.equal(joined({ login: { worldState: { hashedSeed: 2216047223550517800n } } }).worldIdentity, '2216047223550517800');
    assert.equal(joined({ login: { hashedSeed: [1, 2] } }).worldIdentity, '1,2');
    // A seed of zero is a server keeping it to itself: scope.js then goes by the address, as it did.
    assert.equal(joined({ login: { worldState: { hashedSeed: 0n } } }).worldIdentity, '0');
});

test('with no seed sent, a world keeps its name on a new LAN port', () => {
    const name = joined().worldIdentity;
    assert.match(name, /^[0-9a-f]{16}$/);
    assert.equal(joined({ port: 60111 }).worldIdentity, name);
    assert.equal(scopeOf(joined(), { host: 'lan-host', port: 51234 }), `world:${name}/overworld`);
});

test('with no seed sent, another spawn point or another host is another world', () => {
    const name = joined().worldIdentity;
    assert.notEqual(joined({ spawn: spawnAt(-48, 71, 128) }).worldIdentity, name);
    assert.notEqual(joined({ host: 'other-host' }).worldIdentity, name);
});

test('worlds that spawn at 0, 0, as every flat one does, are told apart by port as well', () => {
    const atOrigin = port => joined({ port, spawn: spawnAt(0, -60, 0) }).worldIdentity;
    assert.equal(atOrigin(51234), atOrigin(51234));
    assert.notEqual(atOrigin(51234), atOrigin(60111));
});

test('a spawn point moved while the bot plays does not rename the world', () => {
    const bot = joined();
    const name = bot.worldIdentity;
    bot._client.emit('spawn_position', spawnAt(500, 80, 500));
    assert.equal(bot.worldIdentity, name);
});

test('with neither a seed nor a spawn point the world has no name', () => {
    assert.equal(joined({ spawn: null }).worldIdentity, undefined);
});

test('a packet written and read with 26.4\'s own game data names the world', () => {
    const { createSerializer, createDeserializer, states } = require('minecraft-protocol');
    const spawn = spawnAt(-512, 66, -240);
    const packet = createSerializer({ state: states.PLAY, isServer: true, version: '26.4' }).createPacketBuffer({ name: 'spawn_position', params: spawn });
    const read = createDeserializer({ state: states.PLAY, isServer: false, version: '26.4' }).parsePacketBuffer(packet).data;
    assert.equal(read.name, 'spawn_position');
    assert.match(joined({ spawn: read.params }).worldIdentity, /^[0-9a-f]{16}$/);
    const packets = version => JSON.stringify(registryFactory(version).protocol);
    assert.ok(!packets('26.4').includes('hashedSeed'), 'no packet has the seed');
    assert.ok(packets('26.3').includes('hashedSeed'), 'which 26.3 did send');
});
