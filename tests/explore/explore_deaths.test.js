// SPDX-License-Identifier: CC0-1.0
// A death ends the walk it came on: the bot doesn't go on that way by itself, and is told of the deaths on its way.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { deathsThatWay } from '../../src/agent/explore/deaths.js';
import { ON, parseDirection, startHeading, turnBetween } from '../../src/agent/explore/heading.js';
import { installExplore } from '../../src/agent/explore/install.js';
import { getCommand } from '../../src/agent/commands/index.js';
import { RECENT_DEATHS } from '../../src/agent/death_recovery/points.js';
import { WORLD_MEMORY } from '../../src/agent/memory/points.js';
import { kernelOf } from '../../src/agent/framework/index.js';
import { answer } from '../helpers/slots.js';
import { tempDir } from '../helpers/temp_dir.js';

const EAST = parseDirection('east'), WEST = parseDirection('west');
const MINUTE = 60_000, NOW = 100 * MINUTE;
const at = (x, z, { mob = 'pillager', ago = 10, dimension = 'overworld' } = {}) => ({ spot: { x, y: 64, z }, mob, at: NOW - ago * MINUTE, dimension });
const told = (deaths, angle = EAST, here = { x: 0, y: 64, z: 0 }) => deathsThatWay({ deaths, here, angle, dimension: 'overworld', now: NOW });

test('deaths on the way are told as they were: how often, by what, how long ago, how far on', () => {
    assert.equal(told([at(62, 4)]), 'You died once that way in the last 10 minutes, to a pillager, about 60 blocks on.');
    assert.equal(told([at(58, -6, { ago: 25.5 }), at(66, 9)]), 'You died twice that way in the last 26 minutes, to a pillager, about 60 blocks on.');
    assert.equal(told([at(30, 0), at(90, 10, { mob: 'enderman' }), at(120, 0)]), 'You died 3 times that way in the last 10 minutes, to a pillager and an enderman, 30 to 120 blocks on.');
    assert.equal(told([at(40, 0, { mob: null })]), 'You died once that way in the last 10 minutes, about 40 blocks on.');
    assert.equal(told([at(40, 0), at(44, 0, { mob: null })]), 'You died twice that way in the last 10 minutes, once to a pillager, about 40 blocks on.');
});

test('not the ones behind, off to the side, long ago, far off or in another dimension', () => {
    assert.equal(told([at(-60, 0), at(20, 80), at(60, 0, { ago: 61 }), at(400, 0), at(60, 0, { dimension: 'the_nether' })]), '');
    assert.equal(told([]), '');
});

test('left to choose, the bot picks a way it did not die on, of ways as new as each other', () => {
    const here = { x: 0, y: 64, z: 0 }, died = angle => turnBetween(angle, EAST) < 1;
    for (const newGround of [() => 1, () => null]) for (const random of [() => 0, () => 0.5, () => 0.99]) {
        const { heading } = startHeading({ direction: ON, here, leg: 32, newGround, died, random });
        assert.ok(!died(heading), `heading ${heading}`);
    }
    assert.equal(startHeading({ direction: EAST, here, leg: 32, died }).heading, EAST, 'told a way, it goes there');
    const all = startHeading({ direction: ON, here, leg: 32, newGround: angle => (angle === WEST ? 1 : 0), died: () => true });
    assert.equal(all.heading, WEST, 'with deaths on every side the newest ground wins');
});

// ---- On an agent ----

const agents = [];
afterEach(() => { for (const agent of agents.splice(0)) kernelOf(agent)?.remove('explore'); });

/** An agent that walks straight on pretend legs. `onWalk(walks)` runs as each stretch is walked. */
function agentThat({ onWalk = () => {}, deaths = [], memory = null } = {}) {
    const pos = { x: 0, y: 64, z: 0 };
    let walks = 0;
    const bot = Object.assign(new EventEmitter(), { registry: { blocksByName: {}, entitiesByName: {} }, game: { dimension: 'overworld' } });
    const agent = { bot, actions: { runAction: (label, fn) => fn().then(result => ({ ...result, message: result.text, interrupted: false, label })) } };
    agents.push(agent);
    const legsFor = () => ({
        position: () => ({ ...pos }), interrupted: () => false,
        walk: point => { pos.x = point.x; pos.z = point.z; onWalk(++walks); return Promise.resolve('arrived'); },
        lookAround: () => Promise.resolve(false), newGround: () => null, find: () => null, recall: () => null,
    });
    installExplore(agent, { config: { explore: true }, deps: { legsFor } });
    answer(agent, RECENT_DEATHS, () => deaths);
    if (memory) answer(agent, WORLD_MEMORY, memory);
    const die = () => { bot.emit('death'); pos.x = 0; pos.z = 0; };
    return { agent, bot, pos, die, explore: (direction, distance) => getCommand('!explore', agent).perform.structured(agent, direction, distance) };
}

test('back from a death, exploring on is a new walk, and not the one the bot died on', async () => {
    const dir = tempDir('explore-deaths-'), memory = { isOpen: true, dir, scope: 'world/overworld' };
    let dies = true;
    const made = agentThat({ memory, onWalk: walks => { if (dies && walks === 2) made.die(); } });
    await made.explore('east', 64);
    assert.equal(existsSync(path.join(dir, 'explore.json')), false, 'nor is it kept for after a restart');
    dies = false;
    const random = Math.random;
    Math.random = () => 0.5; // with nothing to go by, west
    try { assert.match((await made.explore('on', 32)).text, /heading west/); } finally { Math.random = random; }
    made.die();
    assert.equal(existsSync(path.join(dir, 'explore.json')), false, 'a death between two walks ends the last one too');
});

test('with no death in between, it goes on the way it went', async () => {
    const made = agentThat();
    await made.explore('east', 64);
    assert.match((await made.explore('on', 32)).text, /heading east/);
});

test('what exploring answers names the recent deaths that way', async () => {
    const deaths = [{ spot: { x: 120, y: 64, z: 5 }, mob: 'pillager', at: Date.now() - 4.5 * MINUTE, dimension: 'overworld' }];
    const made = agentThat({ deaths });
    assert.match((await made.explore('east', 64)).text, /^Explored 64 blocks east.* You died once that way in the last 5 minutes, to a pillager, about 60 blocks on\.$/);
    assert.doesNotMatch((await made.explore('north', 64)).text, /died/);
});
