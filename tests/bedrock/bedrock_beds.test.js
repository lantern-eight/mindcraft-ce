// SPDX-License-Identifier: CC0-1.0
// goToBed sleeps in the nearest bed nobody is in, picked by its head half. Bedrock Edition names a bed's
// halves and its sleeper with its own properties, `head_piece_bit` and `occupied_bit`, so both are read
// there (core hook B4).
import test from 'node:test';
import assert from 'node:assert/strict';
import registryFactory from 'prismarine-registry';
import blockFactory from 'prismarine-block';
import Vec3 from 'vec3';
import { goToBed } from '../../src/agent/library/skills.js';
import { BEDROCK_VERSION } from '../helpers/game_version.js';

const registry = registryFactory(`bedrock_${BEDROCK_VERSION}`);
const Block = blockFactory(registry);

// A Bedrock bed block in the given state, at a position.
function bedHalf(position, { head, occupied }) {
    const type = registry.blocksByName.bed;
    for (let stateId = type.minStateId; stateId <= type.maxStateId; stateId++) {
        const block = Block.fromStateId(stateId, 0);
        const state = block.getProperties();
        if (Boolean(state.head_piece_bit) === head && Boolean(state.occupied_bit) === occupied) {
            block.position = position;
            return block;
        }
    }
    throw new Error('no such bed state');
}

// A bed along x: its foot at `x`, its head one block on. The game may mark both halves taken, or the head.
const bed = (x, occupied) => [bedHalf(new Vec3(x, 64, 0), { head: false, occupied }), bedHalf(new Vec3(x + 1, 64, 0), { head: true, occupied })];

// A bot at the origin among `blocks`, which teleports (cheat mode) and records the bed it lies down in.
function botAmong(blocks) {
    const slept = [];
    const bot = {
        output: '', interrupt_code: false, isSleeping: false,
        entity: { position: new Vec3(0.5, 64, 0.5) },
        modes: { isOn: name => name === 'cheat', pause: () => {} },
        // a teleport moves the bot, which goToPosition waits to see
        chat: message => {
            const to = message.match(/^\/tp @s (\S+) (\S+) (\S+)$/);
            if (to) bot.entity.position = new Vec3(Number(to[1]), Number(to[2]), Number(to[3]));
        },
        findBlocks: ({ matching, count = 1 }) => blocks.filter(matching)
            .sort((a, b) => a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position))
            .slice(0, count).map(b => b.position),
        blockAt: position => blocks.find(b => b.position.equals(position)) ?? null,
        sleep: async block => { slept.push(block.position.toString()); },
    };
    return { bot, slept };
}

test('on Bedrock, goToBed passes over a bed someone is in and sleeps in a free one by its head', async () => {
    const { bot, slept } = botAmong([...bed(2, true), ...bed(6, false)]);
    assert.equal(await goToBed(bot), true);
    assert.deepEqual(slept, [new Vec3(7, 64, 0).toString()]);
});

test('on Bedrock, with every bed taken, goToBed finds none', async () => {
    const { bot, slept } = botAmong(bed(2, true));
    assert.equal(await goToBed(bot), false);
    assert.deepEqual(slept, []);
});
