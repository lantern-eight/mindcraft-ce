// SPDX-License-Identifier: CC0-1.0
// Getting into bed: with the server's own reason when it may not sleep there, and from a spot the bed is seen from.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import Vec3 from 'vec3';
import { lieDown } from '../src/agent/library/lie_down.js';
import { WORLD_QUERIES } from '../src/agent/library/world_queries.js';
import { answer } from './helpers/slots.js';
import { loadGameData } from './helpers/game_data.js';

await loadGameData();

const bed = { name: 'red_bed', position: new Vec3(2, 64, 0), boundingBox: 'block' };
function sleeper({ words = [], refuses = true, inView = true } = {}) {
    const bot = new EventEmitter(), said = [], walks = [];
    Object.assign(bot, {
        registry: { blocksArray: [] },
        entity: { position: new Vec3(0.5, 64, 0.5) }, interrupt_code: false,
        blockAt: p => ({ name: 'air', position: p, boundingBox: 'empty' }), blockAtCursor: () => null, lookAt: () => Promise.resolve(),
        sleep() {
            for (const [translate, text] of words) bot.emit('message', { translate, toString: () => text });
            return refuses ? Promise.reject(new Error('bot is not sleeping')) : Promise.resolve();
        },
    });
    // A bed known from memory alone, as one behind a wall is.
    answer(bot, WORLD_QUERIES, { blockAt: () => (inView ? bed : { ...bed, rememberedAt: 1 }), believedAt: (_bot, p) => (p.x === 2 ? bed : bot.blockAt(p)) });
    return { bot, said, walks, skills: { goToGoal: (_bot, goal) => { walks.push(goal); return Promise.resolve(true); }, log: (_bot, text) => said.push(text) } };
}

test('a bed that doesn\'t take the bot says why in the server\'s words', async () => {
    const text = 'You may not rest now; there are monsters nearby';
    const { bot, skills } = sleeper({ words: [['chat.type.text', 'hello'], ['block.minecraft.bed.not_safe', text], ['block.minecraft.set_spawn', 'Respawn point set']] });
    await assert.rejects(lieDown(bot, bed, skills), { message: text });
    assert.equal(bot.listenerCount('message'), 0);
});

test('with no word from the server the game\'s own error stands', async () => {
    const { bot, skills } = sleeper({ words: [['block.minecraft.set_spawn', 'Respawn point set']] });
    await assert.rejects(lieDown(bot, bed, skills), { message: 'bot is not sleeping' });
});

test('a click the server lets go by without a word is made once more', async () => {
    const { bot, skills } = sleeper();
    let clicks = 0;
    const silent = () => Promise.reject(new Error('bot did not sleep'));
    bot.sleep = () => { clicks++; return clicks === 2 ? Promise.resolve() : silent(); };
    assert.equal(await lieDown(bot, bed, skills), true);
    clicks = 2;
    await assert.rejects(lieDown(bot, bed, skills), { message: 'bot did not sleep' });
    assert.equal(clicks, 4, 'and then it is left');
    bot.sleep = () => { clicks++; bot.interrupt_code = true; return silent(); };
    await assert.rejects(lieDown(bot, bed, skills));
    assert.equal(clicks, 5, 'nor is it by a bot that was stopped');
});

test('a bed in view is got into from where the bot stands, one it can\'t see from a spot it can', async () => {
    const seen = sleeper({ refuses: false });
    assert.equal(await lieDown(seen.bot, bed, seen.skills), true);
    assert.equal(seen.walks.length, 0);
    const hidden = sleeper({ refuses: false, inView: false });
    assert.equal(await lieDown(hidden.bot, bed, hidden.skills), true);
    const [goal] = hidden.walks, near = { x: 4, y: 64, z: 0 }, far = { x: 5, y: 64, z: 0 };
    assert.deepEqual([near, far].map(cell => goal.isEnd(cell)), [true, false], 'where it sees the bed, and no farther off than a bed takes it from');
});

test('a bed behind a wall it may not open is left, and it says what is in the way', async () => {
    const { bot, skills, said } = sleeper({ inView: false });
    bot.blockAtCursor = () => ({ name: 'oak_planks', position: new Vec3(1, 65, 0) });
    assert.equal(await lieDown(bot, bed, skills), false);
    assert.match(said.join(' '), /oak_planks is in the way/);
});
