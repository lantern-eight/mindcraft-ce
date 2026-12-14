// SPDX-License-Identifier: CC0-1.0
// Through a player's screen the bot looks a little down while it walks, so the ground it steps on next is in
// view; with the view all around, and for every other look, nothing changes. The enderman guard judges the
// look as it is really made.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vec3 } from 'vec3';
import { tiltWalkingLook, WALKING_PITCH, DESCENT_PITCH } from '../../src/agent/fairplay/walking_gaze.js';
import { attach } from '../helpers/attach.js';
import { ask } from '../../src/agent/framework/index.js';
import { WALK_GLANCE } from '../../src/agent/body/points.js';
import { guardGaze } from '../../src/agent/reflexes/gaze.js';

function walker({ screen = {}, moving = true, now } = {}) {
    const looks = [];
    const bot = {
        entity: { position: new Vec3(0, 64, 0), eyeHeight: 1.62, yaw: 0, pitch: 0 },
        entities: {},
        pathfinder: { isMoving: () => moving },
        look: async (yaw, pitch, force) => { looks.push(pitch); },
    };
    attach(bot, ctx => tiltWalkingLook(ctx, { getScreen: () => screen, ...(now ? { now } : {}) }));
    return { bot, looks, setMoving: value => { moving = value; } };
}

test('the pathfinder\'s level look while walking is tilted down under a narrow view; nothing else is', async () => {
    const { bot, looks, setMoving } = walker();
    await bot.look(1, 0);
    assert.equal(looks.at(-1), WALKING_PITCH, 'walking: looking at the ground ahead');
    await bot.look(1, 0, true);
    assert.equal(looks.at(-1), 0, 'a forced level look is someone else\'s');
    await bot.look(1, 0.3);
    assert.equal(looks.at(-1), 0.3, 'a look with its own pitch');
    setMoving(false);
    await bot.look(1, 0);
    assert.equal(looks.at(-1), 0, 'standing still');

    const allAround = walker({ screen: null });
    await allAround.bot.look(1, 0);
    assert.equal(allAround.looks.at(-1), 0, 'all around, the walk looks as it always has');
});

test('on a step up the look stays level, so the cell the head goes into is in view; on a step down it looks at the floor below', async () => {
    const { bot, looks } = walker();
    const handlers = {};
    // The walker's bot has no events: another like it that has, with the gaze put on over its own look.
    const events = { ...bot, look: async (yaw, pitch) => { looks.push(pitch); },
        on: (event, fn) => { (handlers[event] ??= []).push(fn); } };
    attach(events, ctx => tiltWalkingLook(ctx, { getScreen: () => ({}) }));
    const emit = (event, value) => handlers[event]?.forEach(fn => fn(value));
    emit('path_update', { path: [{ x: 1.5, y: 65, z: 0.5 }, { x: 2.5, y: 66, z: 0.5 }] });
    await events.look(1, 0);
    assert.equal(looks.at(-1), 0, 'the next step is a block up: level');
    emit('path_update', { path: [{ x: 1.5, y: 64, z: 0.5 }, { x: 2.5, y: 65, z: 0.5 }] });
    await events.look(1, 0);
    assert.equal(looks.at(-1), WALKING_PITCH, 'the next step is level: at the ground ahead');
    emit('path_update', { path: [{ x: 1.5, y: 63, z: 0.5 }, { x: 2.5, y: 62, z: 0.5 }] });
    await events.look(1, 0);
    assert.equal(looks.at(-1), DESCENT_PITCH, 'the next step is a block down: further down, at its floor');
    emit('path_update', { path: [{ x: 1.5, y: 65, z: 0.5 }] });
    emit('path_reset', 'stuck');
    await events.look(1, 0);
    assert.equal(looks.at(-1), WALKING_PITCH, 'no route: as before');
});

test('a glance asked for while it walks takes the walking look\'s pitch for a moment, and no other look\'s', async () => {
    let time = 1000;
    const { bot, looks } = walker({ now: () => time });
    ask(bot, WALK_GLANCE)(0.7, 500);
    await bot.look(1, 0);
    assert.equal(looks.at(-1), 0.7, 'the walk looks where the glance asked');
    await bot.look(1, -0.2);
    assert.equal(looks.at(-1), -0.2, 'a look with its own pitch is left as asked');
    time += 499;
    await bot.look(1, 0);
    assert.equal(looks.at(-1), 0.7, 'still, within the moment');
    time += 2;
    await bot.look(1, 0);
    assert.equal(looks.at(-1), WALKING_PITCH, 'and then the walk looks at the ground ahead again');

    // With the view all around there is no walking look to lend: a glance changes nothing.
    const allAround = walker({ screen: null, now: () => time });
    ask(allAround.bot, WALK_GLANCE)(0.7, 500);
    await allAround.bot.look(1, 0);
    assert.equal(allAround.looks.at(-1), 0);
});

test('the gaze guard judges the tilted look, in whichever order the two were put on', async () => {
    // An enderman 6 blocks north, standing below the bot: its eyes are where a walking look
    // tilted 25 degrees down would meet them.
    const enderman = { id: 3, name: 'enderman', type: 'hostile', position: new Vec3(0, 60.27, -6), height: 2.9 };
    for (const guardFirst of [true, false]) {
        const looks = [];
        const bot = {
            entity: { position: new Vec3(0, 64, 0), eyeHeight: 1.62, yaw: 0, pitch: 0 },
            entities: { 3: enderman },
            nearestEntity: () => null,
            pathfinder: { isMoving: () => true },
            look: async (yaw, pitch) => { looks.push(pitch); },
        };
        if (guardFirst) attach(bot, guardGaze);
        attach(bot, ctx => tiltWalkingLook(ctx, { getScreen: () => ({}) }));
        if (!guardFirst) attach(bot, guardGaze);
        await bot.look(0, 0);
        assert.ok(looks[0] < WALKING_PITCH - 0.01, `lowered past the enderman's eyes (${guardFirst ? 'guard first' : 'guard last'}): ${looks[0]}`);
    }
});
