// SPDX-License-Identifier: CC0-1.0
// Turning a bot from a side by its walking keys (src/agent/tick_reflexes/keys_away.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import Vec3 from 'vec3';
import registryFactory from 'prismarine-registry';
import { createKeysAway, keysFrom } from '../src/agent/tick_reflexes/keys_away.js';
import { installReflexes } from './helpers/tick_reflexes.js';
import '../src/agent/bedrock/edition.js'; // registers Bedrock's answers to the seam's questions
import { startTickPhase } from '../src/utils/tick.js';
import { BEDROCK_VERSION, GAME_VERSION } from './helpers/game_version.js';

// The way a bot facing `yaw` walks with these keys, in the world.
function wayOf(yaw, keys) {
    const ahead = Number(keys.forward) - Number(keys.back), right = Number(keys.right) - Number(keys.left);
    const length = Math.hypot(ahead, right) || 1;
    return { x: (-Math.sin(yaw) * ahead + Math.cos(yaw) * right) / length, z: (-Math.cos(yaw) * ahead - Math.sin(yaw) * right) / length };
}

test('whichever way the bot faces, the keys take it away from the side', () => {
    for (let degrees = -180; degrees < 180; degrees += 7) {
        const yaw = degrees * Math.PI / 180;
        for (const side of [{ x: 1, z: 0 }, { x: 0, z: -1 }, { x: -1, z: 1 }]) for (const asked of [{ forward: true }, { forward: true, right: true }, {}]) {
            const way = wayOf(yaw, keysFrom(yaw, asked, [{ ...side, away: true }]));
            if (side.x) assert.ok(way.x * side.x < -0.25, `${degrees} degrees, ${JSON.stringify({ side, asked, way })}`);
            if (side.z) assert.ok(way.z * side.z < -0.25, `${degrees} degrees, ${JSON.stringify({ side, asked, way })}`);
        }
    }
});

test('a walk past the side goes on past it', () => {
    // Facing east, a little to the south, with the side to the south.
    const yaw = -Math.PI / 2 - 0.2;
    const way = wayOf(yaw, keysFrom(yaw, { forward: true }, [{ x: 0, z: 1, away: true }]));
    assert.ok(way.x > 0.5 && way.z < -0.3, JSON.stringify(way));
});

test('with no good ground to go away to, the bot goes no nearer', () => {
    for (let degrees = -180; degrees < 180; degrees += 7) {
        const yaw = degrees * Math.PI / 180;
        const way = wayOf(yaw, keysFrom(yaw, { forward: true }, [{ x: 0, z: 1, away: false }]));
        assert.ok(way.z <= 0.11, `${degrees} degrees, ${JSON.stringify(way)}`);
    }
    // Between two such sides it stands, or goes straight along between them.
    assert.deepEqual(keysFrom(0.4, { right: true }, [{ x: 1, z: 0, away: false }, { x: -1, z: 0, away: false }]),
        { forward: false, back: false, left: false, right: false, sprint: false });
});

test('the keys asked for come back as they were asked for', () => {
    const pressed = { forward: true, back: false, left: false, right: false, jump: false, sprint: true, sneak: false };
    const bot = { entity: { yaw: 0 }, controlState: pressed };
    const keys = createKeysAway(bot);
    keys.turnFrom([{ x: 0, z: -1, away: true }]); // a side to the north, the way the bot walks
    assert.equal(bot.controlState.forward, false);
    assert.equal(bot.controlState.back, true);
    assert.equal(bot.controlState.sprint, false);
    assert.equal(pressed.forward, true, 'what was asked for is left as it is');
    pressed.jump = true;
    assert.equal(bot.controlState.jump, true, 'the other keys are read as ever');
    bot.controlState.forward = false; // asked for meanwhile
    keys.letGo();
    assert.deepEqual({ ...bot.controlState }, { ...pressed, forward: false });
    keys.stop();
    assert.equal(bot.controlState, pressed, 'the bot has its own keys back once the module is gone');
});

test('the lava guard keeps a bot out of lava beside it on both editions, by its speed or by its keys', () => {
    // A bot near the east side of its cell, facing north and walking east by its right key: what the reflex makes of
    // that, given the names of the blocks about it.
    const guarded = (registry, names) => {
        const bot = new EventEmitter();
        const keys = { forward: false, back: false, left: false, right: true, jump: false, sprint: false, sneak: false };
        Object.assign(bot, {
            registry, game: { gameMode: 'survival' }, entities: {},
            entity: { position: new Vec3(0.7, 64, 0.5), velocity: new Vec3(0.1, 0, 0), onGround: true, isInWater: false, isInLava: false, yaw: 0, pitch: 0 },
            inventory: { slots: {}, items: () => [] }, controlState: keys,
            getControlState: key => keys[key], setControlState(key, on) { keys[key] = on; }, look: async () => {}, lookAt: async () => {}, activateItem() {}, deactivateItem() {}, attack() {},
            blockAt: pos => {
                const at = pos.floored(), name = names[`${at.x},${at.y}`] ?? (at.y < 64 ? 'stone' : 'air');
                return { name, position: at, boundingBox: /air|lava/.test(name) ? 'empty' : 'block' };
            },
        });
        startTickPhase(bot, 'early');
        startTickPhase(bot, 'late');
        installReflexes(bot);
        bot.emit('physicsTick');
        // The way it goes from here: by its own speed on Java, by the keys the game reads on Bedrock.
        const { left, right } = bot.controlState;
        const goes = registry.type === 'bedrock' ? Number(right) - Number(left) : Math.sign(bot.entity.velocity.x);
        return { bot, goes };
    };
    for (const registry of [registryFactory(GAME_VERSION), registryFactory(`bedrock_${BEDROCK_VERSION}`)]) {
        const on = registry.type;
        const beside = guarded(registry, { '1,64': 'lava' });
        assert.ok(beside.bot.lava_guarded, `at its feet's level: ${on}`);
        assert.equal(beside.goes, -1, `turned away: ${on}`);
        assert.equal(beside.bot.getControlState('right'), true, `the key asked for stays asked for: ${on}`);
        assert.equal(guarded(registry, { '1,63': 'lava' }).goes, -1, `under the next cell: ${on}`);
        assert.equal(guarded(registry, { '1,63': 'air', '1,62': 'lava' }).goes, -1, `two blocks under the next cell: ${on}`);
        const magma = registry.type === 'bedrock' ? 'magma' : 'magma_block';
        for (const behind of [{ '-1,64': 'lava' }, { '-1,63': magma }])
            assert.equal(guarded(registry, { '1,64': 'lava', ...behind }).goes, 0, `held, with ${JSON.stringify(behind)}: ${on}`);
        assert.equal(guarded(registry, {}).goes, 1, 'nothing to turn from');
    }
});
