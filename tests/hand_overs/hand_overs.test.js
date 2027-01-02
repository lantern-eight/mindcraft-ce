// SPDX-License-Identifier: CC0-1.0
// A bot that is brought something by another: told of it, it stands still and picks it up, and a person is told nothing.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import path from 'node:path';
import Vec3 from 'vec3';
import { io as connect } from 'socket.io-client';
import { closeMindServer, createMindServer, registerAgent } from '../../src/mindcraft/mindserver.js';
import { ask } from '../../src/agent/framework/index.js';
import { HAND_OVER, WORLD_QUERIES } from '../../src/agent/library/points.js';
import { giveToPlayer } from '../../src/agent/library/skills.js';
import { installHandOvers } from '../../src/agent/hand_overs/install.js';
import { watchLooks } from '../../src/agent/perception/look_around.js';
import { answer } from '../helpers/slots.js';
import { tempDir } from '../helpers/temp_dir.js';

/** Ben, at work, with Ada five blocks off. `said`: what he told the MindServer. */
function setup(t) {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
    const said = [], stops = { keys: 0 };
    const socket = Object.assign(new EventEmitter(), { timeout: () => ({ emit: (event, to, word, answer) => { said.push([event, to, word]); answer?.(null, { waits: true }); } }) });
    const ada = { id: 2, type: 'player', name: 'player', username: 'Ada', position: new Vec3(5, 64, 0) };
    const bot = Object.assign(new EventEmitter(), {
        username: 'Ben', health: 20, output: '', interrupt_code: false, pathfinder: {}, entity: { id: 1, type: 'player', username: 'Ben', position: new Vec3(0, 64, 0), onGround: true },
        players: { Ben: {}, Ada: {} }, bag: {}, inventory: { items: () => Object.entries(bot.bag).map(([name, count]) => ({ name, count })) },
        lookAt: () => Promise.resolve(), clearControlStates() { stops.keys++; }, setControlState() {},
    });
    bot.entities = { 1: bot.entity, 2: ada };
    const agent = { name: 'Ben', bot, isIdle: () => !agent.actions.currentActionLabel, actions: { currentActionLabel: 'action:collectBlocks', progress: { reset() {} } } };
    const handle = installHandOvers(agent, { config: { hand_overs: true }, socket, bots: () => [{ name: 'Ada', in_game: true }, { name: 'Ben', in_game: true }, { name: 'Cal', in_game: false }] });
    const hears = word => { let answer; socket.emit('hand-over', 'Ada', word, told => { answer = told; }); return answer.waits; };
    /** So many seconds go by. Answers whether its legs are held at the end of them. */
    const pass = async seconds => { for (let i = 0; i < seconds * 10; i++) { t.mock.timers.tick(100); await new Promise(resolve => setImmediate(resolve)); } return held(); };
    const held = () => (bot.pathfinder.holdUntil ?? 0) > performance.now();
    return { agent, bot, ada, said, stops, hears, pass, handle };
}
const BREAD = { item: 'bread', count: 3 };

test('told that something is coming, a bot stands still until it has it, and goes on', async t => {
    const { bot, hears, pass, stops } = setup(t);
    bot.bag = { bread: 1 };
    assert.equal(hears(BREAD), true);
    assert.equal(await pass(5), true);
    assert.equal(stops.keys, 1, 'the keys are let go of once');
    bot.bag = { bread: 4 };
    assert.equal(await pass(1), false);
});

test('it waits for fifteen seconds at the most, and for half of any minute', async t => {
    const { hears, pass } = setup(t);
    assert.equal(hears(BREAD), true);
    assert.equal(await pass(14), true);
    assert.equal(await pass(2), false);
    assert.equal(hears(BREAD), true);
    await pass(9);
    assert.equal(hears({ over: true }), false);
    assert.equal(await pass(1), false, 'the other one gave it up');
    assert.equal(hears(BREAD), true, 'what is left of that half');
    assert.equal(await pass(5), true);
    assert.equal(await pass(2), false);
    assert.equal(hears(BREAD), false);
    await pass(60);
    assert.equal(hears(BREAD), true);
});

test('not in danger, in bed, at a reflex, with something to hand over itself, or for a bot that is elsewhere', async t => {
    const { agent, bot, hears, pass } = setup(t);
    const zombie = { id: 3, type: 'hostile', name: 'zombie', position: new Vec3(0, 64, 9), metadata: [] };
    const cases = {
        'a zombie near': [() => { bot.entities[3] = zombie; }, () => { delete bot.entities[3]; }],
        'just hurt': [() => { bot.lastDamageTime = Date.now(); }, () => { bot.lastDamageTime = 0; }],
        'asleep': [() => { bot.isSleeping = true; }, () => { bot.isSleeping = false; }],
        'in a fight': [() => { agent.actions.currentActionLabel = 'mode:self_defense'; }, () => { agent.actions.currentActionLabel = ''; }],
        'giving': [() => { agent.actions.currentActionLabel = 'action:givePlayer'; }, () => { agent.actions.currentActionLabel = ''; }],
        'in another world': [() => { delete bot.players.Ada; }, () => { bot.players.Ada = {}; }],
    };
    for (const [name, [begins, ends]] of Object.entries(cases)) {
        begins();
        assert.equal(hears(BREAD), false, name);
        ends();
    }
    assert.equal(hears(BREAD), true);
    assert.equal(await pass(1), true);
    bot.entities[3] = zombie;
    assert.equal(await pass(1), false, 'it does not wait on with a zombie coming');
});

test('a jump is landed first, and picking things up by itself is left to do that', async t => {
    const { agent, bot, hears, pass, stops } = setup(t);
    bot.entity.onGround = false;
    hears(BREAD);
    assert.equal(await pass(1), false);
    assert.equal(stops.keys, 0);
    bot.entity.onGround = true;
    assert.equal(await pass(1), true);
    agent.actions.currentActionLabel = 'mode:item_collecting';
    await pass(1);
    await new Promise(resolve => setImmediate(resolve));
    bot.pathfinder.holdUntil = 0;
    assert.equal(await pass(1), false);
});

test('it steps up to what landed out of its reach, and not to what lay there before', async t => {
    const { bot, hears, pass } = setup(t);
    const item = (id, x) => ({ id, name: 'item', type: 'object', position: new Vec3(x, 64, 0) });
    const looks = [];
    bot.lookAt = at => { looks.push(Math.round(at.x)); return Promise.resolve(); };
    bot.setControlState = (key, on) => { if (key === 'forward' && on) bot.walks = true; };
    bot.entities[7] = item(7, -4);
    hears(BREAD);
    await pass(3);
    assert.ok(!bot.walks && !looks.includes(-4));
    bot.entities[8] = item(8, 3);
    assert.equal(hears({ thrown: true }), true);
    await pass(1);
    assert.ok(!bot.walks, 'it may be flying still');
    await pass(1);
    assert.ok(bot.walks && looks.includes(3));
    bot.pathfinder.holdUntil = 0;
    assert.equal(await pass(1), true, 'and its own walk does not take it elsewhere meanwhile');
});

test('a step up to what landed ends with the wait: a zombie in view, and the keys are let go of at once', async t => {
    const { bot, hears, pass } = setup(t);
    const keys = {};
    bot.setControlState = (key, on) => { keys[key] = on; };
    hears(BREAD);
    await pass(1);
    bot.entities[8] = { id: 8, name: 'item', type: 'object', position: new Vec3(3, 64, 0) };
    hears({ thrown: true });
    await pass(1.5);
    assert.deepEqual(keys, { sneak: true, forward: true });
    bot.entities[3] = { id: 3, type: 'hostile', name: 'zombie', position: new Vec3(0, 64, 9), metadata: [] };
    assert.equal(await pass(0.2), false);
    assert.deepEqual(keys, { sneak: false, forward: false });
});

test('through a player\'s screen it turns round to who comes, and again to what came down behind it', async t => {
    const { agent, bot, hears, pass } = setup(t);
    const sees = ({ position }) => (position.x < 0) === (Math.sin(bot.entity.yaw) > 0);
    const turns = [];
    Object.assign(bot.entity, { yaw: Math.PI / 2, pitch: 0 }); // west, with her in the east
    bot.look = yaw => { bot.entity.yaw = yaw; turns.push('round'); return Promise.resolve(); };
    bot.lookAt = at => { bot.entity.yaw = at.x < 0 ? Math.PI / 2 : -Math.PI / 2; turns.push(at.x < 0 ? 'west' : 'east'); return Promise.resolve(); };
    watchLooks(bot, { getScreen: () => ({ widthDegrees: 100 }) });
    answer(agent, WORLD_QUERIES, { entities: () => Object.values(bot.entities).filter(entity => entity === bot.entity || sees(entity)) });
    hears(BREAD);
    await pass(3);
    assert.equal(turns[0], 'round');
    assert.equal(turns.at(-1), 'east');
    bot.entities[8] = { id: 8, name: 'item', type: 'object', position: new Vec3(-3, 64, 0) };
    turns.length = 0;
    hears({ thrown: true });
    await pass(4);
    assert.ok(turns.includes('round') && turns.includes('west'), turns.join(' '));
});

test('the other bot is told once it is near, and when that is over; a person, or a bot that is away, is not', async t => {
    const { agent, said } = setup(t);
    const giving = ask(agent, HAND_OVER)('ada', 'bread', 3);
    await giving.near(40);
    assert.deepEqual(said, []);
    await giving.near(12); await giving.near(4);
    giving.thrown();
    giving.over();
    assert.deepEqual(said, [{ item: 'bread', count: 3 }, { thrown: true }, { over: true }].map(word => ['hand-over', 'Ada', word]));
    for (const name of ['Sam', 'Cal', 'Ben']) assert.equal(ask(agent, HAND_OVER)(name, 'bread', 3), null, name);
});

test('a hand-over that comes to nothing lets the other bot go at once', async t => {
    const { bot, said, pass } = setup(t);
    bot.bag = { bread: 3 };
    bot.entity.height = 1.8;
    // Ada is four blocks off, and as far each time the bot has walked up to her.
    bot.pathfinder = { setMovements() {}, setGoal() {}, goto: () => Promise.resolve(), stop() {} };
    bot.lookAt = () => { delete bot.entities[2]; return Promise.resolve(); };
    bot.entities[2].position = new Vec3(3, 64, 0);
    const giving = giveToPlayer(bot, 'bread', 'Ada', 3);
    await pass(2);
    assert.equal(await giving, false);
    assert.match(bot.output, /lost sight of Ada/);
    assert.deepEqual(said.map(([, , word]) => word), [{ item: 'bread', count: 3 }, { over: true }]);
});

test('and so does one that is stopped on the way', async t => {
    const { bot, said } = setup(t);
    bot.bag = { bread: 3 };
    bot.entities[2].position = new Vec3(3, 64, 0);
    bot.lookAt = () => Promise.reject(new Error('Action cancelled'));
    await assert.rejects(giveToPlayer(bot, 'bread', 'Ada', 3), /Action cancelled/);
    assert.deepEqual(said.map(([, , word]) => word), [{ item: 'bread', count: 3 }, { over: true }]);
});

const dir = tempDir('hand-overs-');
const server = createMindServer(false, 0, { bots_dir: path.join(dir, 'bots'), sessions_dir: path.join(dir, 'sessions') });
await once(server, 'listening');
after(closeMindServer);
const join = async (name, token) => {
    const socket = connect(`http://127.0.0.1:${server.address().port}`, { transports: ['websocket'], reconnection: false, auth: { agentToken: token } });
    await once(socket, 'connect');
    after(() => socket.close());
    return socket;
};

test('the MindServer passes it on from one bot to the other, and answers nobody else', async () => {
    for (const name of ['Ada', 'Ben'])
        registerAgent({ profile: { name, model: 'test-model' }, host: '127.0.0.1', port: 25565, minecraft_version: 'auto', auth: 'offline' }, 3111, `token-${name}`);
    const [ada, ben] = [await join('Ada', 'token-Ada'), await join('Ben', 'token-Ben')];
    for (const [socket, name] of [[ada, 'Ada'], [ben, 'Ben']]) socket.emit('login-agent', name);
    ben.on('hand-over', (from, word, answer) => answer({ waits: from === 'Ada' && word.item === 'bread' }));
    await new Promise(resolve => setTimeout(resolve, 100));
    const tell = (socket, ...args) => new Promise(resolve => socket.timeout(900).emit('hand-over', ...args, (error, told) => resolve(error ? 'no answer' : told)));
    assert.deepEqual(await tell(ada, 'Ben', BREAD), { waits: true });
    assert.equal(await tell(ada, 'Sam', BREAD), null);
    assert.equal(await tell(ada, 'Ada', BREAD), null, 'not to itself');
    assert.equal(await tell(ben, 'Ada', BREAD), null, 'she does not answer');
    assert.equal(await tell(await join('Eve', 'token-of-nobody'), 'Ben', BREAD), 'no answer');
});
