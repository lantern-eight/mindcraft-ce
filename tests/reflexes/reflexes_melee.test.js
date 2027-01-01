// SPDX-License-Identifier: CC0-1.0
// The fight's own moves (src/agent/reflexes/melee.js): how far a hit reaches, which mob to hit next, when to
// step back while the weapon recharges, and when the way to a mob is open enough to sprint straight at it.
// Plain objects stand in for mobs, and a map for the blocks the bot knows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { reachTo, pickTarget, shouldStepBack, openWayTo, charged, fightLetGo, withinLeash, fightMelee } from '../../src/agent/reflexes/melee.js';
import { createShield } from '../../src/agent/reflexes/shield.js';
import { takeHand, itemInUse } from '../../src/agent/hand.js';
import { watchLooks } from '../../src/agent/perception/look_around.js';
import { MOB_RULE } from '../../src/agent/library/points.js';
import { answer } from '../helpers/slots.js';

const eye = { x: 0.5, y: 65.62, z: 0.5 };
const mob = (id, x, z, extra = {}) => ({ id, name: 'zombie', position: { x, y: 64, z }, width: 0.6, height: 1.95, ...extra });

test('reach is measured from the eye to the nearest point of the mob\'s body, as the game does', () => {
    // A zombie 3.2 blocks east, feet to feet: its near side is 2.9 from the eye's line, level with the eye.
    assert.ok(Math.abs(reachTo(eye, mob(1, 3.7, 0.5)) - 2.9) < 1e-9);
    // Right next to it: nothing between.
    assert.equal(reachTo(eye, mob(1, 0.7, 0.5)), 0);
    // A mob on a ledge above: the height counts too.
    const above = reachTo(eye, mob(1, 2.5, 0.5, { position: { x: 2.5, y: 68, z: 0.5 } }));
    assert.ok(Math.abs(above - Math.hypot(1.7, 68 - 65.62)) < 1e-9);
    // A spider is wide: 1.4 across, so its side is closer than a zombie's at the same place.
    assert.ok(reachTo(eye, mob(1, 4, 0.5, { width: 1.4 })) < reachTo(eye, mob(1, 4, 0.5)));
});

test('re-picking: the target in reach is kept; out of reach, the nearest mob in reach is taken instead', () => {
    const near = mob(2, 2.5, 0.5), far = mob(1, 6.5, 0.5), behind = mob(3, -1.0, 0.5);
    assert.equal(pickTarget(near, [far, behind], eye, 3).id, 2, 'a target in reach is finished first');
    // Fighting the far one while another bites from behind: turn to the one in reach.
    assert.equal(pickTarget(far, [far, near, behind], eye, 3).id, 3, 'the nearest in reach');
    // Nothing in reach: keep going after the one it was fighting.
    assert.equal(pickTarget(far, [far, mob(4, 9.5, 0.5)], eye, 3).id, 1);
    // Its target gone: the nearest of the rest, or nothing.
    assert.equal(pickTarget(null, [far, mob(4, 9.5, 0.5)], eye, 3).id, 1);
    assert.equal(pickTarget(null, [], eye, 3), null);
});

test('a swing waits until the weapon is recharged, with a tick to spare', () => {
    assert.equal(charged({ now: 1000, lastSwingAt: 0, rechargeMs: 625 }), true);
    assert.equal(charged({ now: 650, lastSwingAt: 0, rechargeMs: 625 }), false, 'a tick short');
    assert.equal(charged({ now: 675, lastSwingAt: 0, rechargeMs: 625 }), true);
});

test('stepping back while recharging: only with a second mob close or the target right on the bot', () => {
    const base = { charged: false, targetReach: 1.2, othersWithin: 0, behindSafe: true };
    assert.equal(shouldStepBack({ ...base, othersWithin: 1 }), true, 'a second mob close: spread them out');
    assert.equal(shouldStepBack({ ...base, targetReach: 0.3 }), true, 'the target right on it');
    assert.equal(shouldStepBack({ ...base }), false, 'one mob at arm\'s length: stand and wait');
    assert.equal(shouldStepBack({ ...base, charged: true, othersWithin: 1 }), false, 'ready to swing: swing');
    assert.equal(shouldStepBack({ ...base, othersWithin: 1, behindSafe: false }), false, 'never back into lava or off a drop');
});

// A flat stone floor with its top at y 63, air above, and whatever `cells` changes ("x,y,z" -> name; null
// for a cell the bot doesn't know).
function world(cells = {}) {
    return pos => {
        const key = `${pos.x},${pos.y},${pos.z}`;
        if (key in cells) return cells[key] === null ? null : { name: cells[key], boundingBox: /air|lava|fire|water/.test(cells[key]) ? 'empty' : 'block' };
        return pos.y <= 63 ? { name: 'stone', boundingBox: 'block' } : { name: 'air', boundingBox: 'empty' };
    };
}
const feet = { x: 0.5, y: 64, z: 0.5 };

test('the way to a mob is open when the ground between is safe and level enough to sprint', () => {
    const zombie = { x: 6.5, y: 64, z: 0.5 };
    assert.equal(openWayTo(world(), feet, zombie), true);
    assert.equal(openWayTo(world({ '2,64,0': 'stone' }), feet, zombie), false, 'a wall between');
    assert.equal(openWayTo(world({ '2,63,0': 'lava' }), feet, zombie), false, 'lava between');
    assert.equal(openWayTo(world({ '3,63,0': null }), feet, zombie), false, 'ground it has not seen');
    assert.equal(openWayTo(world(), feet, { x: 6.5, y: 66, z: 0.5 }), false, 'up on a ledge: the pathfinder finds the way');
    assert.equal(openWayTo(world(), feet, { x: 30.5, y: 64, z: 0.5 }), false, 'too far to rush');
});

test('letting go of a fight that is not working', () => {
    const base = { now: 10000, closestAt: 9000, inReach: false, swingsSinceLanded: 0, lastLandedAt: 9000, startedAt: 0 };
    assert.equal(fightLetGo(base), null);
    assert.equal(fightLetGo({ ...base, closestAt: 3000 }), 'not getting closer', 'out of reach and no closer for 6 s or more');
    assert.equal(fightLetGo({ ...base, closestAt: 3000, inReach: true }), null, 'in reach, distance doesn\'t matter');
    // Swinging in reach and never seeing it flinch: something is in the way, or the hits do nothing.
    assert.equal(fightLetGo({ ...base, inReach: true, swingsSinceLanded: 5, lastLandedAt: 4000 }), 'not landing');
    assert.equal(fightLetGo({ ...base, inReach: true, swingsSinceLanded: 2, lastLandedAt: 4000 }), null, 'a couple of misses happen');
});

test('the leash is on where the bot goes, not where the mob is: a mob against a wall 13 out is still in reach of it', () => {
    const home = { x: 0.5, y: 64, z: 0.5 };
    assert.equal(withinLeash({ x: 13.5, y: 64, z: 0.5 }, home, 3), true, 'the bot stands 10 out to hit it');
    assert.equal(withinLeash({ x: 15.6, y: 64, z: 0.5 }, home, 3), false, 'it would have to go past 12');
});

test('an archer backing away is followed farther: it shoots wherever the bot stops', () => {
    const home = { x: 0.5, y: 64, z: 0.5 };
    const skeleton = x => ({ name: 'skeleton', position: { x, y: 64, z: 0.5 } });
    assert.equal(withinLeash({ x: 20.5, y: 64, z: 0.5 }, home, 3, { name: 'zombie' }), false, 'a zombie that far is let be');
    assert.equal(withinLeash(skeleton(20.5).position, home, 3, skeleton(20.5)), true, 'a skeleton is followed');
    assert.equal(withinLeash(skeleton(28.5).position, home, 3, skeleton(28.5)), false, 'but not past 24');
});

// A bot on a flat stone floor (its top at y 63), holding a stone sword with a shield in the off-hand, that
// writes down what it does: the use of the off-hand, its keys, its swings.
function fighter() {
    const bot = new EventEmitter();
    const did = [];
    const slots = [];
    slots[45] = { name: 'shield' };
    const sword = { name: 'stone_sword' };
    bot.entity = { position: new Vec3(0.5, 64, 0.5), eyeHeight: 1.62 };
    bot.inventory = { slots, items: () => [sword] };
    bot.heldItem = sword;
    bot.blockAt = pos => ({ name: pos.y < 64 ? 'stone' : 'air', boundingBox: pos.y < 64 ? 'block' : 'empty' });
    bot.lookAt = async () => {};
    bot.attack = target => did.push(`swing ${target.id}`);
    bot.equip = async () => {};
    bot.activateItem = offHand => did.push(offHand ? 'shield up' : 'use main hand');
    bot.deactivateItem = () => did.push('shield down');
    const keys = {};
    bot.setControlState = (key, on) => { keys[key] = on; };
    bot.clearControlStates = () => { for (const key in keys) keys[key] = false; };
    bot.pathfinder = { setGoal: () => {}, setMovements: () => {} };
    return { bot, did, keys };
}
const skeleton = (x, drawing) => ({ id: 7, name: 'skeleton', position: new Vec3(x, 64, 0.5), width: 0.6, height: 1.99, drawing });

test('the fight stands behind its shield while an archer draws, and rushes it once the arrow is loosed', async () => {
    const { bot, did, keys } = fighter();
    const shield = createShield(bot);
    let drawing = true, beats = 0, rushedWhileUp = false;
    const mob = () => skeleton(10.5, drawing);
    const outcome = await fightMelee(bot, {
        first: 7, see: () => mob(), shield,
        shotComing: () => (mob().drawing ? mob() : null),
        stop: () => {
            beats++;
            if (beats === 4) drawing = false;          // the arrow is loosed
            if (shield.up && keys.forward) rushedWhileUp = true;
            return beats > 8;
        },
    });
    assert.equal(outcome.ended, 'stopped');
    assert.equal(outcome.blocks, 1);
    assert.deepEqual(did.filter(d => d.startsWith('shield')), ['shield up', 'shield down'], 'up for the draw, down after');
    assert.equal(rushedWhileUp, false, 'never moving with the shield up');
    assert.equal(keys.forward, false, 'the keys let go at the end');
    assert.equal(itemInUse(bot), null, 'the hand is given back');
});

test('the fight swings with the shield down, and neither swings nor raises it in the middle of a meal', async () => {
    const { bot, did } = fighter();
    const shield = createShield(bot);
    const meal = takeHand(bot, 'eat');
    let beats = 0;
    const zombie = { id: 3, name: 'zombie', position: new Vec3(2.0, 64, 0.5), width: 0.6, height: 1.95 };
    await fightMelee(bot, { first: 3, see: () => zombie, shield, shotComing: () => skeleton(10.5, true), stop: () => ++beats > 4 });
    assert.deepEqual(did, [], 'no swing, no shield, while eating');
    meal();
    beats = 0;
    await fightMelee(bot, { first: 3, see: () => zombie, shield, shotComing: () => skeleton(10.5, true), stop: () => ++beats > 2 });
    assert.deepEqual(did, ['swing 3'], 'the zombie in reach comes first; the shield stays down to swing');
});

test('while a glance has the head, the fight stands: it neither turns back to its target nor swings', async () => {
    const { bot, did } = fighter();
    const looks = watchLooks(bot, { getScreen: () => ({}) });
    const started = Date.now();
    looks.holdUntil = started + 300; // a hit from behind turned the head (glance.js)
    const turnedAt = [];
    bot.lookAt = async () => { turnedAt.push(Date.now() - started); };
    const swungAt = [];
    bot.attack = target => { swungAt.push(Date.now() - started); did.push(`swing ${target.id}`); };
    const zombie = { id: 3, name: 'zombie', position: new Vec3(2.0, 64, 0.5), width: 0.6, height: 1.95 };
    try {
        await fightMelee(bot, { first: 3, see: () => zombie, stop: () => Date.now() - started > 700 });
    } finally { looks.stop(); }
    assert.ok(turnedAt.length && turnedAt[0] >= 290, `no turn back to the zombie while the glance holds: ${turnedAt}`);
    assert.ok(swungAt.length && swungAt[0] >= 290, `the swing waits for the glance: ${swungAt}`);
});

test('a mob the bot keeps reaching is no fight "not getting closer", though it gets knocked back after each hit', async () => {
    // A skeleton hit is knocked back, then caught up with and hit again: in reach and out, never nearer than
    // the first time. Being in reach is progress. A clock that runs half a second a beat stands in for time.
    const { bot, did } = fighter();
    const swing = bot.attack;
    bot.attack = target => { swing(target); setImmediate(() => bot.emit('entityHurt', target)); }; // every swing lands: it flinches
    let clock = 0;
    const inReach = () => Math.floor(clock / 1000) % 3 === 0; // in reach one second in three
    const mob = () => ({ id: 9, name: 'skeleton', position: new Vec3(inReach() ? 2.5 : 5.5, 64, 0.5), width: 0.6, height: 1.99 });
    const outcome = await fightMelee(bot, {
        first: 9, see: () => mob(), now: () => clock,
        stop: () => { clock += 500; return clock > 14000; },
    });
    assert.equal(outcome.ended, 'stopped', `it let go: ${outcome.ended}`);
    assert.ok(did.filter(d => d.startsWith('swing')).length >= 3, 'it kept swinging');
});

test('a blow struck a moment after it is asked for recharges from when it lands, and one not struck is asked for again', async () => {
    const { bot } = fighter();
    const zombie = { id: 3, name: 'zombie', position: new Vec3(2.5, 64, 0.5), width: 0.6, height: 1.95 };
    const askedAt = [], struckAt = [];
    // The first comes to nothing; the rest are struck 150 ms late, as from a hop.
    bot.attack = async () => {
        askedAt.push(Date.now());
        if (askedAt.length === 1) return false;
        await new Promise(resolve => setTimeout(resolve, 150));
        struckAt.push(Date.now());
        return true;
    };
    const outcome = await fightMelee(bot, { first: 3, see: () => zombie, stop: () => struckAt.length >= 2 });
    assert.equal(outcome.swings, 2, 'the one not struck is no swing');
    assert.ok(askedAt[1] - askedAt[0] < 400, 'it is asked for again at once');
    assert.ok(askedAt[2] - struckAt[0] >= 625, `a stone sword recharges for 625 ms: ${askedAt[2] - struckAt[0]}`);
});

test('a mob that becomes one the bot leaves alone mid-fight is let go, not swung at again', async t => {
  const { bot, did } = fighter();
  const zombie = { id: 3, name: 'zombie', position: new Vec3(2.0, 64, 0.5), width: 0.6, height: 1.95 };
  // A player name-tags the zombie after the first swing.
  answer(bot, MOB_RULE, { refusal: mob => (mob.kept ? { who: 'the zombie', text: 'it has a name tag', hint: 'Leave it be.' } : null) });
  t.after(() => answer(bot, MOB_RULE, null));
  bot.attack = target => { did.push(`swing ${target.id}`); zombie.kept = true; };
  let beats = 0;
  const outcome = await fightMelee(bot, { first: 3, see: () => zombie, stop: () => ++beats > 20 });
  assert.deepEqual(did, ['swing 3'], 'one swing, before the name tag');
  assert.equal(outcome.ended, 'left alone');
});

test('a fight takes the next mob it may hit, past one it leaves alone', async t => {
  const { bot, did } = fighter();
  const named = { id: 3, name: 'zombie', position: new Vec3(2.0, 64, 0.5), width: 0.6, height: 1.95, kept: true };
  const wild = { id: 4, name: 'zombie', position: new Vec3(0.5, 64, 2.0), width: 0.6, height: 1.95 };
  answer(bot, MOB_RULE, { refusal: mob => (mob.kept ? { who: 'the zombie', text: 'it has a name tag', hint: 'Leave it be.' } : null) });
  t.after(() => answer(bot, MOB_RULE, null));
  let beats = 0;
  await fightMelee(bot, { first: 3, see: id => (id === 3 ? named : wild), foes: () => [named, wild], stop: () => ++beats > 2 });
  assert.deepEqual(did, ['swing 4']);
});

test('a frostbite holding ice balls is run up to before the first swing, and fought like any mob once it has come to blows', async () => {
    // It throws until the bot is within 3 blocks, and again from 5: a swing from the end of the bot's reach, 3 to
    // the near side of its body, would leave it throwing.
    const { bot, did, keys } = fighter();
    let x = 3.7, beats = 0; // 3.2 off, feet to feet: 2.9 to its near side
    const thrower = () => ({ id: 5, name: 'frostbite', heldItem: { name: 'ice_ball' }, position: new Vec3(x, 64, 0.5), width: 0.6, height: 1.95 });
    const seen = [];
    await fightMelee(bot, { first: 5, see: thrower, stop: () => {
        beats++;
        seen.push({ x, forward: keys.forward, sprint: keys.sprint, swings: did.length });
        if (beats === 4) x = 3.3;         // 2.8 off: it has come to blows
        if (beats === 8) x = 5.0;         // knocked back to 4.5: still by hand, and walked after, not sprinted
        if (beats === 12) x = 6.0;        // 5.5 off: throwing again
        return beats > 14;
    } });
    assert.equal(seen[3].swings, 0, 'no swing from 3.2 off');
    assert.equal(seen[3].forward && seen[3].sprint, true, 'but a sprint at it');
    assert.ok(seen[7].swings >= 1, 'swung at once within 3');
    assert.deepEqual([seen[11].forward, seen[11].sprint], [true, false], 'walked after while it fights by hand');
    assert.deepEqual([seen[14].forward, seen[14].sprint], [true, true], 'sprinted at once it throws again');
    // With empty hands it is a zombie: swung at from the end of the reach.
    const other = fighter();
    beats = 0;
    await fightMelee(other.bot, { first: 5, see: () => ({ ...thrower(), heldItem: null, position: new Vec3(3.7, 64, 0.5) }), stop: () => ++beats > 2 });
    assert.deepEqual(other.did, ['swing 5']);
});

test('a mob that steps out of reach while the head turns to it is gone after, not swung at, and the fight goes on', async () => {
    const { bot, did } = fighter();
    let x = 3.6, beats = 0; // in reach when the turn begins
    const zombie = () => ({ id: 3, name: 'zombie', position: new Vec3(x, 64, 0.5), width: 0.6, height: 1.95 });
    bot.lookAt = async () => { if (beats === 1) x = 4.4; };
    bot.attack = target => {
        if (target.position.x > 3.8 || x > 3.8) throw new Error("You can't reach the zombie: it is 3.6 blocks away and you can reach 3.");
        did.push(`swing ${target.id}`);
    };
    const outcome = await fightMelee(bot, { first: 3, see: zombie, stop: () => {
        beats++;
        if (beats === 3) x = 3.0;
        return beats > 4;
    } });
    assert.equal(outcome.ended, 'stopped');
    assert.deepEqual(did, ['swing 3'], 'swung at once it is back in reach');
});

// A zombie the fight sees in some beats and not in others: `hidden(beat)` says when it doesn't.
function seenOnAndOff(hidden, { x = 2.5, dies = () => false } = {}) {
    const { bot, did, keys } = fighter();
    const looked = [], walked = [];
    bot.lookAt = point => { looked.push(point); return Promise.resolve(); };
    const zombie = { id: 3, name: 'zombie', position: new Vec3(x, 64, 0.5), width: 0.6, height: 1.95 };
    let beat = 0, clock = 0;
    const fight = (more = {}) => fightMelee(bot, {
        first: 3, at: zombie.position, now: () => clock,
        see: () => (hidden(beat) || dies(beat) ? null : zombie), died: () => dies(beat),
        stop: () => { beat++; clock += 50; walked.push(Boolean(keys.forward)); return beat > 100; }, ...more,
    });
    return { bot, did, looked, walked, zombie, fight, beats: () => beat };
}

test('a mob out of view for a moment is still being fought', async () => {
    const { did, fight, beats } = seenOnAndOff(beat => beat >= 3 && beat < 15);
    const outcome = await fight({ maxMs: 2000 });
    assert.equal(outcome.ended, 'out of time');
    assert.ok(did.length >= 2, `it swings again once it sees it: ${did.length} in ${beats()} beats`);
});

test('a mob that stays out of view is looked for where it was, walked up to, and then said to be lost, not beaten', async () => {
    const { did, looked, walked, zombie, fight, beats } = seenOnAndOff(beat => beat >= 3, { x: 8.5 });
    const outcome = await fight();
    assert.equal(outcome.ended, 'lost sight');
    assert.deepEqual(did, []);
    assert.ok(beats() * 50 >= 1000 && beats() * 50 <= 2500, `looked for a second or two: ${beats() * 50} ms`);
    assert.ok(looked.length > 10 && looked.every(point => point.x > 2 && point.x <= zombie.position.x), 'toward where it was, or has come to since');
    assert.ok(walked.slice(5, 15).every(Boolean), 'and gone after');
});

test('one seen to fall is beaten, at once; one that died out of view is only lost', async () => {
    const fell = seenOnAndOff(() => false, { dies: beat => beat >= 6 });
    assert.equal((await fell.fight()).ended, 'gone');
    assert.ok(fell.beats() <= 7);
    const unseen = seenOnAndOff(beat => beat >= 6, { dies: beat => beat >= 20 });
    assert.equal((await unseen.fight()).ended, 'lost sight');
});

test('a mob killed after a long turn of the head, in the middle of one, or by a blow from a hop was seen to fall', async () => {
    for (const [name, { turn, hop = 0, diesTurning = false }] of Object.entries({ turn: { turn: 600 }, hop: { turn: 50, hop: 600 }, turning: { turn: 600, diesTurning: true } })) {
        const { bot } = fighter();
        const zombie = { id: 3, name: 'zombie', position: new Vec3(2.5, 64, 0.5), width: 0.6, height: 1.95 };
        let clock = 0, beats = 0, swung = 0, dead = false;
        bot.lookAt = () => { clock += turn; dead ||= diesTurning && swung > 0; return Promise.resolve(); };
        bot.attack = () => { clock += hop; swung++; dead = !diesTurning; return Promise.resolve(); };
        const outcome = await fightMelee(bot, {
            first: 3, see: () => (dead ? null : zombie), died: () => dead, now: () => clock, stop: () => { clock += 50; return ++beats > 60; },
        });
        assert.deepEqual([outcome.ended, outcome.swings], ['gone', 1], name);
        assert.ok(beats <= 4, `${name}: known at once, not after ${beats} beats of looking about`);
    }
});

test('a mob that slips out of view as the fight starts is looked for too', async () => {
    const { did, fight } = seenOnAndOff(beat => beat < 8);
    const outcome = await fight({ maxMs: 1000 });
    assert.equal(outcome.ended, 'out of time');
    assert.ok(did.length >= 1);
    const never = seenOnAndOff(() => true);
    assert.equal((await never.fight({ at: undefined })).ended, 'lost sight', 'with no word of where, there is nowhere to look');
    assert.equal(never.beats(), 0);
});

test('with another mob to fight in view, the one out of view is not waited for', async () => {
    const other = { id: 4, name: 'zombie', position: new Vec3(0.5, 64, 2.5), width: 0.6, height: 1.95 };
    const { bot, did, zombie } = seenOnAndOff(() => false);
    let beats = 0;
    await fightMelee(bot, { first: 3, see: id => (id === 4 ? other : beats < 3 ? zombie : null), foes: () => [other], stop: () => ++beats > 16 });
    assert.ok(did.includes('swing 4'));
});
