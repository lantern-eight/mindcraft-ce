// SPDX-License-Identifier: CC0-1.0
// The sneak held at a deadly edge (src/agent/fairplay/holds.js) on a bot that moves as a Bedrock player does, which is not in all
// things as the keys it holds say.
import test from 'node:test';
import assert from 'node:assert/strict';
import { needsBedrockLibraries } from '../helpers/bedrock_libraries.js';
import { bedrockWalker } from '../helpers/bedrock_walker.js';
import { attach } from '../helpers/attach.js';
import { paceLooks } from '../../src/agent/fairplay/turn_speed.js';
import { startTickPhase } from '../../src/utils/tick.js';
import { registerEdition } from '../../src/agent/edition/index.js';
import { bedrockEdition } from '../../src/agent/bedrock/edition.js';

registerEdition('bedrock', bedrockEdition);

/** A bot on a platform of three blocks by three with nothing under it, its edges watched. `onTick` is called on each tick, before they are. */
function onPlatform(t, onTick = () => {}) {
    const made = bedrockWalker(t, { ground: (x, z) => Math.abs(x) <= 1 && Math.abs(z) <= 1 }), { bot } = made;
    Object.assign(bot, { health: 20, look: (yaw, pitch) => { Object.assign(bot.entity, { yaw, pitch }); return Promise.resolve(); } });
    startTickPhase(bot, 'early');
    bot.on('physicsTick', onTick);
    attach(bot, ctx => paceLooks(ctx, { getSpeed: () => 180, wait: () => new Promise(() => {}) }));
    return made;
}

/** Numbers from 0 to 1 that are the same each time. */
function numbers(seed) {
    return () => {
        seed = seed + 0x6D2B79F5 | 0;
        let n = Math.imul(seed ^ seed >>> 15, 1 | seed);
        n = n + Math.imul(n ^ n >>> 7, 61 | n) ^ n;
        return ((n ^ n >>> 14) >>> 0) / 2 ** 32;
    };
}

for (const when of ['between ticks', 'on the tick']) {
    test(`whatever keys are pressed and let go ${when}, a Bedrock bot stays on a platform over a deadly drop`, { skip: needsBedrockLibraries }, t => {
        for (let seed = 0; seed < 60; seed++) {
            const random = numbers(seed), keys = new Set(), lately = [];
            const { bot, hold, tick } = onPlatform(t, () => { if (when === 'on the tick') hold(...keys); });
            bot.entity.yaw = random() * 2 * Math.PI;
            for (let i = 0; i < 400; i++) {
                const asked = [...keys];
                for (const key of ['forward', 'back', 'left', 'right', 'sprint']) if (random() < 0.15 && !keys.delete(key)) keys.add(key);
                if (when === 'between ticks') hold(...keys);
                const { x, y, z } = tick(...(when === 'on the tick' ? asked : keys));
                lately.push(`${[...keys].join('+')} ${x.toFixed(3)} ${z.toFixed(3)}`);
                assert.ok(y > -0.01, `fell in round ${seed}, tick ${i}: ${lately.slice(-6).join(', ')}`);
            }
        }
    });
}
