// SPDX-License-Identifier: CC0-1.0
// A Bedrock server moves the player itself, from the keys the bot says it holds, and lets the two be half a block apart
// before it says a word. So the bot's own step has to be the server's to the hair: where they differ, a bot that takes
// itself to stand at the rim of a cliff is over it on the server. Each of these is a rule of Bedrock Dedicated Server
// 1.26.60, read from what it put right when it was let allow no difference.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { Vec3 } from 'vec3';
import registryFactory from 'prismarine-registry';
import { needsBedrockLibraries } from '../helpers/bedrock_libraries.js';
import { BEDROCK_VERSION } from '../helpers/game_version.js';

const require = createRequire(import.meta.url);
const SLIDE_KEEPS = 0.546; // of its speed, that a body on ordinary ground has left after a tick
const KEEPS = 0.025;       // of a block, that a sneaking player's body keeps on the one it stands on
const STEP = 0.05;         // what its step is shortened by at a time, at an edge
const SPRINT = 1.3;        // times as hard, that a sprint pushes

// A bot on stone that is there where `ground(x, z)` says so, up to y 0, with walls where `wall(x, z)` does. `tick(...keys)`
// takes one tick with those keys held, and gives where the bot is and how fast it goes on. `sent` has what went to the server.
function walker(t, { ground = () => true, wall = () => false } = {}) {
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
    const tick = (...keys) => {
        for (const control of controls) bot.setControlState(control, keys.includes(control));
        now += 50;
        send();
        const { position: { x, y, z }, velocity } = bot.entity;
        return { x, y, z, vx: velocity.x, vz: velocity.z, speed: Math.hypot(velocity.x, velocity.z) };
    };
    tick(); // it comes to stand
    return { bot, tick, sent };
}
const near = (actual, expected, what) => assert.ok(Math.abs(actual - expected) < 1e-6, `${what}: ${actual}, not ${expected}`);
const step = (name, run) => test(name, { skip: needsBedrockLibraries }, run);

step('two keys held push a Bedrock player no harder than one, standing or sneaking', t => {
    for (const sneak of [[], ['sneak']]) {
        const one = walker(t).tick('forward', ...sneak), two = walker(t).tick('forward', 'left', ...sneak);
        near(two.speed, one.speed, sneak.length ? 'sneaking' : 'standing');
    }
});

step('the slide of a Bedrock player gets slower and slower, and is never cut short', t => {
    const { tick } = walker(t);
    for (let i = 0; i < 5; i++) tick('forward');
    let before = tick();
    for (let i = 0; i < 15; i++) {
        const after = tick();
        near(after.vz / before.vz, SLIDE_KEEPS, `tick ${i} of the slide`);
        before = after;
    }
});

step('a Bedrock player that sneaks with the sprint key held goes at sneaking speed', t => {
    const sprinting = walker(t), walking = walker(t);
    sprinting.tick('forward', 'sprint');
    walking.tick('forward');
    for (let i = 0; i < 30; i++) {
        sprinting.tick('forward', 'sprint', 'sneak');
        walking.tick('forward', 'sneak');
    }
    near(sprinting.tick('forward', 'sprint', 'sneak').speed, walking.tick('forward', 'sneak').speed, 'speed');
});

step('a Bedrock player that stands up moves at sneaking speed for that tick, and sprints from the next', t => {
    const upright = walker(t).tick('forward').speed;
    const { tick } = walker(t);
    for (let i = 0; i < 5; i++) tick('sneak');
    const first = upright * 0.3;
    near(tick('forward', 'sprint').speed, first, 'the tick it stands up on');
    near(tick('forward', 'sprint').speed, first * SLIDE_KEEPS + upright * SPRINT, 'the tick after');
});

step('from a standstill a Bedrock player sets off for one tick, and asks for its sprint on the next', t => {
    const upright = walker(t).tick('forward').speed;
    const relative = value => Math.round(value / upright * 100) / 100;
    const startsAfter = still => {
        const { tick, sent } = walker(t);
        for (let i = 0; i < 5; i++) tick('forward', 'sprint');
        for (let i = 0; i < still; i++) tick();
        sent.length = 0;
        const speeds = [tick('forward', 'sprint'), tick('forward', 'sprint')].map(({ speed }) => relative(speed));
        return { speeds, asked: sent.findIndex(({ input_data }) => input_data.includes('start_sprinting')) };
    };
    const sliding = { speeds: [SPRINT, SPRINT * SLIDE_KEEPS + SPRINT].map(speed => relative(speed * upright)), asked: 0 };
    const standing = { speeds: [1, SLIDE_KEEPS + SPRINT].map(speed => relative(speed * upright)), asked: 1 };
    assert.deepEqual(startsAfter(12), sliding, 'it slides still');
    assert.deepEqual(startsAfter(16), standing, 'it slides too slowly to see');
    assert.deepEqual(startsAfter(60), standing, 'it stands');
});

step('a Bedrock player sprints on along a wall for as long as it goes more along it than into it', t => {
    const { bot, tick } = walker(t, { wall: (x, z) => z === -2 });
    const along = degrees => {
        bot.entity.yaw = -degrees * Math.PI / 180; // from straight into the wall, to its right
        for (let i = 0; i < 20; i++) tick('forward', 'sprint');
        assert.ok(bot.entity.isCollidedHorizontally, 'it is at the wall');
        return bot.entity.isSprinting;
    };
    assert.equal(along(45), true, 'it slides on twice as fast as it runs into the wall');
    assert.equal(along(15), false, 'nearly straight into the wall it walks');
    assert.equal(along(45), true, 'and with the key still held it sprints again');
});

step('sneaking at an edge, a Bedrock player keeps a little of itself on the block, and no speed once it stands', t => {
    const { tick } = walker(t, { ground: (x, z) => z >= 0 });
    let at, held = 0;
    for (let i = 0; i < 60; i++) {
        const before = at?.z;
        at = tick('forward', 'sneak');
        if (at.z === before) { held++; assert.equal(Math.abs(at.vz), 0, `tick ${i}`); }
    }
    assert.ok(held > 10, 'it is held there');
    assert.equal(at.y, 0, 'it stands');
    assert.ok(at.z >= -0.3 + KEEPS && at.z < -0.3 + KEEPS + STEP, `it stopped at ${at.z}`);
});

step('no edge holds a Bedrock player on the tick it stands up', t => {
    const { tick } = walker(t, { ground: (x, z) => z >= 0 });
    for (let i = 0; i < 60; i++) tick('forward', 'sneak');
    const at = tick('forward');
    assert.ok(at.z < -0.3 + KEEPS, `it went on, to ${at.z}`);
});
