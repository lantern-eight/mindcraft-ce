// The reflexes that answer something in the air (the shield, the fireball batted back) follow each projectile
// from the moment it appears. Under a provider that answers from sight, one the bot can't see for a tick is
// left alone for that tick and answered once it is seen again; it is forgotten only when the server takes it
// away. The list of what the bot knows of is not asked for on every tick.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { startTickPhase } from '../src/utils/tick.js';
import { installReflexes } from './helpers/tick_reflexes.js';
import { WORLD_QUERIES } from '../src/agent/library/world_queries.js';
import { answer } from './helpers/slots.js';
import { hitDistance } from '../src/agent/library/hit_reach.js';

function reflexBot(offHand = null) {
    const me = { id: 0, name: 'player', type: 'player', position: new Vec3(0, 64, 0), yaw: 0, pitch: 0, onGround: true, velocity: new Vec3(0, 0, 0) };
    const bot = new EventEmitter();
    Object.assign(bot, {
        username: 'Bot', health: 20, entity: me, entities: { 0: me }, game: { gameMode: 'survival' },
        inventory: { slots: { 45: offHand }, items: () => [] },
        uses: [], hits: [], controls: new Map(), usingHeldItem: false,
        setControlState(key, value) { this.controls.set(key, value); },
        getControlState(key) { return !!this.controls.get(key); },
        look() { return Promise.resolve(); },
        lookAt() { return Promise.resolve(); },
        attack(entity) { this.hits.push(entity.name); },
        activateItem(offHand) { this.usingHeldItem = true; this.uses.push(offHand ? 'shield' : 'main'); },
        deactivateItem() { this.usingHeldItem = false; this.uses.push('release'); },
        consume: () => Promise.resolve(),
        blockAt: () => ({ name: 'air', boundingBox: 'empty' }),
    });
    startTickPhase(bot, 'early');
    startTickPhase(bot, 'late');
    installReflexes(bot);
    return bot;
}

const ticks = (bot, n) => { for (let i = 0; i < n; i++) bot.emit('physicsTick'); };

// A provider like fair play's, for this bot: it hands out what the bot knows of, and `hidden` is out of its sight.
function sightProvider(bot, hidden) {
    const provider = { calls: 0, entities: bot => { provider.calls++; return Object.values(bot.entities).filter(e => !hidden.has(e.id)); } };
    answer(bot, WORLD_QUERIES, provider);
    return provider;
}

test('an arrow out of sight for a tick is still blocked once it is seen', t => {
    const hidden = new Set();
    const bot = reflexBot({ name: 'shield' });
    sightProvider(bot, hidden);
    const arrow = { id: 30, name: 'arrow', position: new Vec3(16, 65, 0), velocity: new Vec3(-1.5, 0, 0) };
    bot.entities[30] = arrow;
    hidden.add(30);
    bot.emit('entitySpawn', arrow);
    ticks(bot, 1);
    assert.deepEqual(bot.uses, [], 'not answered while it can not be seen');
    hidden.delete(30);
    ticks(bot, 4);
    assert.deepEqual(bot.uses, ['shield'], 'the shield goes up for it once it is seen');
});

test('an ice ball thrown at the bot raises the shield, as an arrow does', () => {
    const bot = reflexBot({ name: 'shield' });
    sightProvider(bot, new Set());
    // As a frostbite throws one on Java Edition 26.4: about a block and a half a tick, from ten blocks off.
    const ball = { id: 31, name: 'ice_ball', position: new Vec3(10, 65.4, 0), velocity: new Vec3(-1.6, 0.1, 0) };
    bot.entities[31] = ball;
    bot.emit('entitySpawn', ball);
    ticks(bot, 2);
    assert.deepEqual(bot.uses, ['shield']);
    // A snowball is nothing to raise a shield for.
    const other = reflexBot({ name: 'shield' });
    sightProvider(other, new Set());
    const snowball = { id: 32, name: 'snowball', position: new Vec3(10, 65.4, 0), velocity: new Vec3(-1.6, 0.1, 0) };
    other.entities[32] = snowball;
    other.emit('entitySpawn', snowball);
    ticks(other, 2);
    assert.deepEqual(other.uses, []);
});

test('a fireball out of sight for a tick is still batted back once it is seen', t => {
    const hidden = new Set();
    const bot = reflexBot();
    sightProvider(bot, hidden);
    const ghast = { id: 40, name: 'ghast', type: 'hostile', height: 4, position: new Vec3(20, 62, 0) };
    const fireball = { id: 41, name: 'fireball', position: new Vec3(12, 65.5, 0), velocity: new Vec3(0, 0, 0) };
    bot.entities[40] = ghast;
    bot.entities[41] = fireball;
    bot.emit('entitySpawn', fireball);
    hidden.add(41);
    ticks(bot, 1);
    hidden.delete(41);
    ticks(bot, 15); // to within a player's reach
    assert.ok(bot.hits.includes('fireball'), 'batted back');
});

test('with a shield and nothing in the air, the entity list is not asked for on every tick', t => {
    const bot = reflexBot({ name: 'shield' });
    const provider = sightProvider(bot, new Set());
    ticks(bot, 20);
    // the shield looks for a mob taking aim five times a second, and the phantom reflex twice
    assert.ok(provider.calls <= 7, `asked ${provider.calls} times in 20 ticks`);
});

// A ghast's fireball as the game flies one, for a bot at the origin: it gains 0.1 a tick and keeps 0.95 of its speed,
// and the server says where it is every ten ticks. `each` is told, tick by tick, where it really is.
function flyFireball(bot, each = () => {}) {
    const ghast = { id: 40, name: 'ghast', type: 'hostile', height: 4, position: new Vec3(24, 63, 0) };
    const ball = { id: 41, name: 'fireball', type: 'projectile', width: 1, height: 1, position: new Vec3(20, 65.5, 0), velocity: new Vec3(0, 0, 0) };
    bot.entities[40] = ghast;
    bot.entities[41] = ball;
    bot.emit('entitySpawn', ball);
    const way = new Vec3(0, 64.4, 0).minus(ball.position).normalize();
    let where = ball.position.clone(), speed = 0.1;
    for (let tick = 1; tick <= 60; tick++) {
        speed = (speed + 0.1) * 0.95;
        where = where.plus(way.scaled(speed));
        if (where.x < 0.8) return; // it blows up at the bot
        if (tick % 10 === 0) ball.position = where.clone();
        each(where);
        ticks(bot, 1);
    }
}

test('a fireball is swung at once it is within a player\'s reach, and not before', () => {
    const bot = reflexBot();
    sightProvider(bot, new Set());
    let where = null;
    const from = [];
    bot.attack = entity => from.push(hitDistance(new Vec3(0, 65.62, 0), entity, where));
    flyFireball(bot, now => { where = now; });
    assert.ok(from.length >= 2, `swings: ${from.length}`);
    assert.ok(from.every(distance => distance <= 3.2), `each from within reach: ${from.map(d => d.toFixed(1))}`);
});

test('a fireball from behind is turned to in time to be sent back where it came from, at a player\'s turning speed', () => {
    const bot = reflexBot(), { entity } = bot, toGhast = -Math.PI / 2;
    sightProvider(bot, new Set());
    const off = () => Math.abs(Math.atan2(Math.sin(toGhast - entity.yaw), Math.cos(toGhast - entity.yaw)));
    let asked = false;
    bot.lookAt = () => { asked = true; return Promise.resolve(); };
    const facing = [];
    bot.attack = () => facing.push(off());
    entity.yaw = toGhast + Math.PI * 0.75; // three eighths of a turn away
    flyFireball(bot, () => {
        if (asked) entity.yaw += Math.sign(Math.sin(toGhast - entity.yaw)) * Math.min(off(), Math.PI / 20);
        asked = false;
    });
    assert.ok(facing.length >= 2, `swings: ${facing.length}`);
    assert.ok(facing[0] < Math.PI / 6, `it faced ${Math.round(facing[0] * 57.3)} degrees off at its first swing`);
});

test('a fireball the bot faces already doesn\'t stop it any sooner', () => {
    const bot = reflexBot();
    sightProvider(bot, new Set());
    bot.entity.yaw = -Math.PI / 2;
    let where = null, first = null;
    bot.lookAt = () => { first ??= where.x; return Promise.resolve(); };
    flyFireball(bot, now => { where = now; });
    assert.ok(first < 11, `it stopped with the ball ${first.toFixed(1)} blocks off`);
});
