// SPDX-License-Identifier: CC0-1.0
// A bot in a Bedrock player's own physics: its keys go through the library's client input, which also decides what the server
// is told, a tick at a time.
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { Vec3 } from 'vec3';
import registryFactory from 'prismarine-registry';
import { BEDROCK_VERSION } from './game_version.js';

const require = createRequire(import.meta.url);

/**
 * A bot on stone that is there where `ground(x, z)` says so, up to y 0, with walls where `wall(x, z)` does.
 * @param {object} t - the test
 * @returns {{bot: object, hold: function, step: function, tick: function, sent: object[]}} `hold(...keys)` holds those keys and no
 *   others, `step()` takes one tick and gives where the bot is and how fast it goes on, and `tick(...keys)` does both. `sent` has
 *   what went to the server.
 */
export function bedrockWalker(t, { ground = () => true, wall = () => false } = {}) {
    const registry = registryFactory(`bedrock_${BEDROCK_VERSION}`);
    const Block = require('prismarine-block')(registry);
    const bot = new EventEmitter(), sent = [];
    Object.assign(bot, {
        registry, jumpTicks: 0, jumpQueued: false, fireworkRocketDuration: 0, inventory: { slots: [] },
        entity: { position: new Vec3(0.5, 0, 0.5), velocity: new Vec3(0, 0, 0), onGround: true, yaw: 0, pitch: 0 },
        _client: Object.assign(new EventEmitter(), { queue: (name, packet) => { if (name === 'player_auth_input') sent.push(packet); } }),
        blockAt(at) {
            const cell = at.floored();
            const solid = cell.y < 0 ? ground(cell.x, cell.z) : wall(cell.x, cell.z);
            return Object.assign(new Block(registry.blocksByName[solid ? 'stone' : 'air'].id, 0, 0), { position: cell });
        },
    });
    let now = Date.now(), send;
    t.mock.method(Date, 'now', () => now);
    t.mock.method(globalThis, 'setInterval', fn => { send = fn; return { unref() {} }; });
    require('mineflayer/lib/bedrock_plugins/client_input.js')(bot);
    bot.emit('spawn');
    const controls = Object.keys(bot.controlState);
    const hold = (...keys) => { for (const control of controls) bot.setControlState(control, keys.includes(control)); };
    const step = () => {
        now += 50;
        send();
        const { position: { x, y, z }, velocity } = bot.entity;
        return { x, y, z, vx: velocity.x, vz: velocity.z, speed: Math.hypot(velocity.x, velocity.z) };
    };
    const tick = (...keys) => { hold(...keys); return step(); };
    step(); // it comes to stand
    return { bot, hold, step, tick, sent };
}
