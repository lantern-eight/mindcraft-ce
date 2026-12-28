// SPDX-License-Identifier: CC0-1.0
// Who is on the locator bar, from what each edition's server sends, and that nobody stays on it who has left it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { javaEdition } from '../../src/agent/edition/java.js';
import { bedrockEdition } from '../../src/agent/bedrock/edition.js';

const SAM = '00000000-0000-0000-0000-00000000000a', ME = '00000000-0000-0000-0000-00000000000b';

function javaBot() {
    return { username: 'Andy', _client: new EventEmitter(), uuidToUsername: { [SAM]: 'Sam', [ME]: 'Andy' }, players: { Sam: { username: 'Sam' }, Andy: { username: 'Andy' } } };
}
const waypoint = (bot, operation, type, data, uuid = SAM) => bot._client.emit('tracked_waypoint', { operation, waypoint: { hasUUID: true, uuid, icon: { style: 'default' }, type, data } });

test('Java: a block near by, a chunk farther off, and only the way past that', () => {
    const bot = javaBot(), watch = javaEdition.locatorWatch(bot);
    waypoint(bot, 'track', 'vec3i', { x: 10, y: 70, z: -4 });
    assert.deepEqual(watch.marks(), [{ name: 'Sam', x: 10.5, y: 70, z: -3.5 }]);
    waypoint(bot, 'track', 'chunk', { chunkX: 12, chunkZ: -1 });
    assert.deepEqual(watch.marks(), [{ name: 'Sam', x: 200, y: null, z: -8 }]);
    waypoint(bot, 'update', 'azimuth', 1.5);
    assert.deepEqual(watch.marks(), [{ name: 'Sam', heading: 1.5 }]);
    waypoint(bot, 'untrack', 'empty', undefined);
    assert.deepEqual(watch.marks(), []);
});

test('Java: not the bot itself, a player who has left, or one from before it changed worlds', () => {
    const bot = javaBot(), watch = javaEdition.locatorWatch(bot);
    waypoint(bot, 'track', 'vec3i', { x: 0, y: 70, z: 0 }, ME);
    assert.deepEqual(watch.marks(), []);
    waypoint(bot, 'track', 'vec3i', { x: 0, y: 70, z: 0 });
    const sam = bot.players.Sam;
    delete bot.players.Sam;
    assert.deepEqual(watch.marks(), []);
    bot.players.Sam = sam;
    assert.equal(watch.marks().length, 1);
    bot._client.emit('respawn', {});
    assert.deepEqual(watch.marks(), []);
    watch.stop();
    assert.equal(bot._client.listenerCount('tracked_waypoint') + bot._client.listenerCount('respawn'), 0);
});

function bedrockBot() {
    return { username: 'Andy', _client: new EventEmitter(), game: { dimension: 'overworld', gameRules: {} },
        players: { Sam: { username: 'Sam', entityUniqueId: -7n }, Andy: { username: 'Andy', entityUniqueId: 1n } } };
}
const SPOT = { x: 5, y: 40, z: 6 };

test('Bedrock: a player\'s location, and that they hide', () => {
    const bot = bedrockBot(), watch = bedrockEdition.locatorWatch(bot);
    bot._client.emit('player_location', { entity_unique_id: -7n, type: 'coordinates', position: SPOT });
    assert.deepEqual(watch.marks(), [{ name: 'Sam', ...SPOT }]);
    bot._client.emit('player_location', { entity_unique_id: -7n, type: 'type_hide' });
    assert.deepEqual(watch.marks(), []);
});

test('Bedrock: a dot on the bar is moved, hidden, and taken off', () => {
    const bot = bedrockBot(), watch = bedrockEdition.locatorWatch(bot);
    const send = (action, dot) => bot._client.emit('locator_bar', { waypoints: [{ group_handle: 'h', action, waypoint: { update_flags: 0, ...dot } }] });
    send('add', { actor_unique_id: -7n, visible: true, world_position: { position: SPOT, dimension_id: 0 } });
    send('update', { world_position: { position: { ...SPOT, x: 9 }, dimension_id: 0 } });
    assert.equal(watch.marks()[0].x, 9);
    bot.game.dimension = 'the_nether';
    assert.deepEqual(watch.marks(), [], 'in another dimension');
    bot.game.dimension = 'overworld';
    send('update', { visible: false });
    assert.deepEqual(watch.marks(), []);
    send('update', { visible: true });
    assert.equal(watch.marks().length, 1);
    send('remove', {});
    assert.deepEqual(watch.marks(), []);
});

test('Bedrock: nobody with the game rule off, and nobody who sneaks near by', () => {
    const bot = bedrockBot(), watch = bedrockEdition.locatorWatch(bot);
    bot._client.emit('player_location', { entity_unique_id: -7n, type: 'coordinates', position: SPOT });
    bot.game.gameRules.playerWaypoints = false;
    assert.deepEqual(watch.marks(), []);
    delete bot.game.gameRules.playerWaypoints;
    bot.players.Sam.entity = { crouching: true };
    assert.deepEqual(watch.marks(), []);
    bot.players.Sam.entity = null;
    assert.equal(watch.marks().length, 1);
});
test('Bedrock: near the bot the dot is where the player is, not where the server last put it', () => {
    const bot = bedrockBot(), watch = bedrockEdition.locatorWatch(bot);
    const send = (action, dot) => bot._client.emit('locator_bar', { waypoints: [{ group_handle: 'h', action, waypoint: { update_flags: 0, ...dot } }] });
    bot._client.emit('player_location', { entity_unique_id: -7n, type: 'coordinates', position: SPOT });
    send('add', { actor_unique_id: -7n, visible: true, client_position_authority: false, world_position: { position: SPOT, dimension_id: 0 } });
    send('update', { client_position_authority: true });
    assert.deepEqual(watch.marks(), [], 'the client has no such player yet');
    bot.players.Sam.entity = { position: { x: 1, y: 2, z: 3 } };
    assert.deepEqual(watch.marks(), [{ name: 'Sam', x: 1, y: 2, z: 3 }]);
    send('update', { client_position_authority: false, world_position: { position: { ...SPOT, y: 32769 }, dimension_id: 0 } });
    assert.deepEqual(watch.marks(), [{ name: 'Sam', ...SPOT, y: null }]);
});
