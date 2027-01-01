// SPDX-License-Identifier: CC0-1.0
// goToBed asks the BED_CHOICE slot which of the free beds to try first, and goes on to the next when it can't get into
// one. With no answer it goes to the nearest and to no other.
import test from 'node:test';
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { goToBed } from '../src/agent/library/skills.js';
import { BED_CHOICE } from '../src/agent/library/points.js';
import { answer } from './helpers/slots.js';

// A bot at the origin with a free bed's head at each x. It teleports (cheat mode), and a bed at one of `takenOnArrival`
// has somebody in it once the bot is there.
function botWith(xs, takenOnArrival = []) {
    const slept = [], went = [];
    const bed = x => ({ name: 'red_bed', position: new Vec3(x, 64, 0),
        getProperties: () => ({ part: 'head', facing: 'east', occupied: takenOnArrival.includes(x) && went.includes(x) }) });
    const bot = {
        output: '', interrupt_code: false, isSleeping: false, entity: { position: new Vec3(0.5, 64, 0.5) },
        modes: { isOn: name => name === 'cheat', pause: () => {} },
        chat: message => {
            const [command, , x, y, z] = message.split(' ');
            if (command !== '/tp') return;
            bot.entity.position = new Vec3(Number(x), Number(y), Number(z));
            went.push(Math.floor(Number(x)));
        },
        findBlocks: ({ matching, count = 1 }) => xs.map(bed).filter(matching).slice(0, count).map(block => block.position),
        blockAt: position => (xs.includes(position.x) ? bed(position.x) : null),
        sleep: async block => { slept.push(block.position.x); },
    };
    return { bot, slept, went };
}
const farthestFirst = beds => [...beds].reverse();

test('with no answer it is the nearest bed, and no other when that one is taken', async () => {
    const free = botWith([3, 6]);
    assert.equal(await goToBed(free.bot), true);
    assert.deepEqual(free.slept, [3]);
    const taken = botWith([3, 6], [3]);
    assert.equal(await goToBed(taken.bot), false);
    assert.deepEqual([taken.slept, taken.went], [[], [3]]);
});

test('with an answer it is the bed that is put first', async () => {
    const { bot, slept, went } = botWith([3, 6]);
    answer(bot, BED_CHOICE, farthestFirst);
    assert.equal(await goToBed(bot), true);
    assert.deepEqual([slept, went], [[6], [6]]);
});

test('a bed somebody got into first is passed over for the next', async () => {
    const { bot, slept, went } = botWith([3, 6], [6]);
    answer(bot, BED_CHOICE, farthestFirst);
    assert.equal(await goToBed(bot), true);
    assert.deepEqual([slept, went], [[3], [6, 3]]);
    assert.match(bot.output, /no longer available/);
});

test('it walks to three beds at most', async () => {
    const all = [3, 6, 9, 12, 15];
    const { bot, slept, went } = botWith(all, all);
    answer(bot, BED_CHOICE, beds => beds);
    assert.equal(await goToBed(bot), false);
    assert.deepEqual([slept, went], [[], [3, 6, 9]]);
});

test('asked for one bed it lies down in that one, and in no other', async () => {
    const free = botWith([3, 6]);
    answer(free.bot, BED_CHOICE, beds => beds);
    assert.equal(await goToBed(free.bot, [{ x: 5, y: 64, z: 0 }, { x: 6, y: 64, z: 0 }]), true);
    assert.deepEqual(free.slept, [6]);
    const taken = botWith([3, 6], [6]);
    answer(taken.bot, BED_CHOICE, beds => beds);
    assert.equal(await goToBed(taken.bot, [{ x: 6, y: 64, z: 0 }]), false);
    assert.deepEqual([taken.slept, taken.went], [[], [6]]);
    assert.match(taken.bot.output, /no longer available/);
});
