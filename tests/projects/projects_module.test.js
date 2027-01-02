// SPDX-License-Identifier: CC0-1.0
// The bot's end of the shared project list: a part it has is a goal of its own, what its Brain reads and can do, and how
// little it is asked for it.
import '../../src/agent/bedrock/edition.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import minecraftData from 'minecraft-data';
import { Vec3 } from 'vec3';
import { projectCrew, call, settled } from '../helpers/project_crew.js';
import { offerMessage } from '../../src/agent/turn/message.js';
import { TURN } from '../../src/agent/turn/points.js';
import { run } from '../../src/agent/framework/index.js';
import { OWN_CHESTS } from '../../src/agent/storage/points.js';
import { LIMITS } from '../../src/mindcraft/projects/board.js';
import { throwing, watchLately } from '../../src/agent/library/lately.js';
import { answer } from '../helpers/slots.js';
import { GAME_VERSION } from '../helpers/game_version.js';
import convoManager from '../../src/agent/conversation.js';

const beds = { name: 'Beds for everyone', why: 'so we can sleep', parts: [{ what: 'gather wool', item: 'white_wool', count: 9 }, { what: 'chop wood', item: 'oak_log', count: 5 }, { what: 'set up the beds' }] };
const openGoals = ({ goals }) => goals.listGoals().filter(goal => goal.status !== 'completed').map(goal => goal.name);

test('a bot alone in its world has no tools for it, reads nothing of it and is asked nothing', async t => {
    const { crew, pass } = projectCrew(t, { Ada: {} });
    await pass(600);
    assert.ok(!crew.Ada.tools().includes('shareProject'));
    assert.equal(crew.Ada.told(), '');
    assert.equal(crew.Ada.asked.length, 0);
    assert.match(crew.Ada.agent.agentSystem.nothingUnderWay(), /until someone speaks to you\.$/);
});

test('with others about, its Brain hears that a part may be offered to it', t => {
    const { crew } = projectCrew(t, { Ada: {}, Ben: {} });
    assert.match(crew.Ada.agent.agentSystem.nothingUnderWay(), /until someone speaks to you or a part of a shared project is offered to you\.$/);
});

test('one request two bots heard is one project, and each takes a part of its own, as a goal', async t => {
    const { crew } = projectCrew(t, { Ada: {}, Ben: {} });
    for (const name of ['Ada', 'Ben']) await offerMessage(crew[name].agent, 'Sam', 'Can you two make beds for all of us?');
    assert.match(await crew.Ada.use('shareProject', beds, 'Sam'), /On the list:\n#1 gather wool, 0 of 9 white wool: open/);
    assert.match(await crew.Ben.use('shareProject', { ...beds, name: 'Places to sleep' }, 'Sam'), /on the list already, written down by Ada.*\n#1/);
    assert.match(await crew.Ada.use('projectPart', { part: 1, do: 'take' }), /#1 is yours/);
    await assert.rejects(crew.Ben.use('projectPart', { part: 1, do: 'take' }), /Ada has #1.*Open: #2/);
    await crew.Ben.use('projectPart', { part: 2, do: 'take' });
    assert.deepEqual([openGoals(crew.Ada), openGoals(crew.Ben)], [['#1 gather wool'], ['#2 chop wood']]);
    assert.deepEqual(crew.Ben.goals.active()[0].target, { item: 'oak_log', count: 5 });
});

test('a bot is told when others heard the request too, until it is on the list', async t => {
    const { crew, pass } = projectCrew(t, { Ada: {}, Ben: {}, Cal: {} });
    const TOO = /said this to/;
    await offerMessage(crew.Ada.agent, 'Sam', 'Ada, build a tower');
    assert.doesNotMatch(crew.Ada.told(), TOO);
    for (const name of ['Ada', 'Ben']) await offerMessage(crew[name].agent, 'Sam', 'Ada and Ben, build a tower');
    assert.match(crew.Ada.told(), /Sam said this to Ben too/);
    await crew.Ada.use('shareProject', { name: 'A tower', parts: [{ what: 'build it', who: 'Ada' }, { what: 'dig stone' }] }, 'Sam');
    assert.doesNotMatch(crew.Ada.told() + crew.Ben.told(), /said this to/);
    await pass(15);
    await offerMessage(crew.Cal.agent, 'Sam', 'everyone, I need a boat');
    assert.match(crew.Cal.told(), /Sam said this to Ada and Ben too/);
    await pass(65);
    assert.doesNotMatch(crew.Cal.told(), TOO);
});

test('the Brain reads its own part first, what is open and who has the rest; the Task reads nothing of it', async t => {
    const { crew } = projectCrew(t, { Ada: {}, Ben: { likes: ['beds'] } });
    await crew.Ada.use('shareProject', { ...beds, parts: beds.parts.map((part, n) => (n === 0 ? { ...part, who: 'Ada' } : n === 1 ? { ...part, who: 'Sam' } : part)) }, 'Sam');
    const told = crew.Ada.told();
    assert.match(told, /asked for by Sam: so we can sleep\n {2}- yours: #1 gather wool, 0 of 9 white wool\n {2}- open: #3 set up the beds\n {2}- Sam, a player, has #2 chop wood, 5 oak log\. Nobody can see how far they are\. Leave it to them/);
    assert.match(crew.Ben.told(), /open: #3 set up the beds \(you would like this one\)/);
    assert.equal(crew.Ada.told('task'), '');
});

test('what changed is read once, by the others, and wakes nobody', async t => {
    const { crew, pass } = projectCrew(t, { Ada: {}, Ben: {} });
    await crew.Ada.use('shareProject', beds);
    crew.Ada.system.held = crew.Ben.system.held = true; // neither is free for an offer
    assert.match(crew.Ben.told(), /New: Ada put "Beds for everyone" on the list/);
    assert.match(crew.Ben.told(), /New: Ada put/, 'again with the next request of the same turn');
    assert.doesNotMatch(crew.Ada.told(), /New:/, 'its own change is no news to it');
    await pass(30);
    assert.doesNotMatch(crew.Ben.told(), /New:/);
    assert.equal(crew.Ben.asked.length, 0);
});

test('a part that came open again more than once says so', async t => {
    const { crew } = projectCrew(t, { Ada: {}, Ben: {} });
    await crew.Ada.use('shareProject', beds);
    const again = / \(came open again 2 times\)/;
    for (const often of [false, false, true]) {
        for (const act of ['take', 'give_back']) {
            assert.equal(again.test(crew.Ben.told()), often, crew.Ben.told());
            await crew.Ben.use('projectPart', { part: 1, do: act });
        }
    }
});

test('the count comes from both bags and the chests as last seen, and closes the part and the goal with no model asked', async t => {
    const { crew, pass, lists } = projectCrew(t, { Ada: {}, Ben: {} });
    await crew.Ada.use('shareProject', { ...beds, parts: beds.parts.slice(0, 2) });
    await crew.Ada.use('projectPart', { part: 1, do: 'take' });
    await crew.Ben.use('projectPart', { part: 2, do: 'take' });
    for (const name of ['Ada', 'Ben']) crew[name].system.held = true;
    crew.Ada.bot.bag = { white_wool: 2 };
    crew.Ben.bot.bag = { white_wool: 1 };
    answer(crew.Ada.agent, OWN_CHESTS, { list: () => [{ x: 1, y: 64, z: 1, own: false, items: { white_wool: 3, dirt: 5 }, free: 20, at: 5 }] });
    answer(crew.Ben.agent, OWN_CHESTS, { list: () => [{ x: 1, y: 64, z: 1, own: false, items: { white_wool: 5 }, free: 20, at: 2 }, { x: 9, y: 64, z: 1, own: false, items: null, free: null, at: null }] });
    await pass(5); lists.sweep(); await settled();
    assert.match(crew.Ada.told(), /yours: #1 gather wool, 6 of 9 white wool/);
    assert.equal(crew.Ada.goals.active()[0].had, 6);
    crew.Ada.bot.bag = { white_wool: 5 };
    await pass(10);
    assert.deepEqual(openGoals(crew.Ada), []);
    assert.match(crew.Ben.told(), /New: .*Ada is done with #1 gather wool/);
    assert.equal(crew.Ada.asked.length + crew.Ben.asked.length, 0);
});

test('what a bot used of its things stays counted, and what it lost, put away or gave another bot does not', async t => {
    const { crew, pass } = projectCrew(t, { Ada: {}, Ben: {} });
    watchLately(crew.Ada.bot);
    await crew.Ada.use('shareProject', beds);
    await crew.Ada.use('projectPart', { part: 1, do: 'take' });
    crew.Ada.system.held = crew.Ben.system.held = true;
    const { bot } = crew.Ada, counted = () => crew.Ada.told().match(/#1 gather wool, (\d+) of 9/)[1];
    const then = async bag => { bot.bag = bag; t.mock.timers.tick(500); await pass(15); return counted(); };
    assert.equal(await then({ white_wool: 6 }), '6');
    assert.equal(await then({ white_wool: 3, white_bed: 1 }), '6', 'a bed was made of three');
    bot.emit('windowClose', { type: 'minecraft:generic_9x3' });
    assert.equal(await then({ white_wool: 2 }), '5', 'one went into a chest it does not know');
    await throwing(bot, 'white_wool', () => { bot.bag = { white_wool: 1 }; return Promise.resolve(); });
    assert.equal(await then({ white_wool: 1 }), '4', 'and one to the ground');
    const dropped = { id: 7, name: 'item', position: bot.entity.position, getDroppedItem: () => ({ name: 'white_wool', count: 1 }) };
    await throwing(bot, 'white_wool', () => { bot.bag = {}; bot.emit('entitySpawn', dropped); return Promise.resolve(); });
    bot.emit('playerCollect', { username: 'Ben' }, dropped);
    assert.equal(await then({}), '3', 'another bot counts what it has itself');
    bot.emit('playerCollect', { username: 'Sam' }, dropped);
    assert.equal(await then({}), '4', 'what a person took they wanted');
    assert.equal(await then({ white_wool: 2 }), '6');
    bot.emit('death');
    await pass(5);
    bot.bag = {};
    bot.emit('spawn');
    assert.equal(await then({}), '4');
});

test('a bed put down for the night and a bucket emptied count once, whoever picks them up', async t => {
    const { crew, pass } = projectCrew(t, { Ada: {}, Ben: {} });
    await crew.Ada.use('shareProject', { name: 'For a camp', parts: [{ what: 'beds', item: 'white_bed', count: 4 }, { what: 'water', item: 'water_bucket', count: 4 }, { what: 'buckets', item: 'bucket', count: 4 }, { what: 'a fire' }] });
    for (const part of [1, 2, 3]) await crew.Ada.use('projectPart', { part, do: 'take' });
    await crew.Ben.use('projectPart', { part: 4, do: 'take' });
    for (const { bot } of Object.values(crew)) bot.registry = minecraftData(GAME_VERSION);
    crew.Ada.system.held = crew.Ben.system.held = true;
    const block = (name, x, state = {}) => ({ name, position: new Vec3(x, 64, 1), getProperties: () => state }), air = x => block('air', x);
    /** What everybody sees change, and then has; and what is counted after that, of each part. */
    const then = async (changes, bags) => {
        for (const { bot } of Object.values(crew)) for (const change of changes) bot.emit('blockUpdate', ...change);
        for (const [name, bag] of Object.entries(bags)) crew[name].bot.bag = bag;
        for (let look = 0; look < 3; look++) t.mock.timers.tick(500);
        await pass(15);
        return ['beds', 'water', 'buckets'].map(what => Number(crew.Ada.told().match(new RegExp(`#\\d ${what}, (\\d+) of 4`))[1]));
    };
    const foot = block('white_bed', 3, { part: 'foot' }), head = block('white_bed', 4, { part: 'head' }), water = block('water', 6, { level: 0 }), runs = block('water', 6, { level: 1 });
    assert.deepEqual(await then([], { Ada: { white_bed: 1, water_bucket: 1 }, Ben: {} }), [1, 1, 1]);
    for (let night = 0; night < 2; night++) {
        assert.deepEqual(await then([[air(3), foot], [air(4), head], [air(6), water]], { Ada: { bucket: 1 } }), [1, 1, 1]);
        assert.deepEqual(await then([[foot, air(3)], [head, air(4)], [water, runs]], { Ada: { white_bed: 1, water_bucket: 1 } }), [1, 1, 1]);
    }
    assert.deepEqual(await then([[air(3), foot], [air(4), head]], { Ada: { water_bucket: 1 } }), [1, 1, 1]);
    assert.deepEqual(await then([[foot, air(3)], [head, air(4)]], { Ben: { white_bed: 1 } }), [1, 1, 1]);
});

test('the same used a second time is told again, though the bag reads as it did', async t => {
    const { crew } = projectCrew(t, { Ada: {}, Ben: {} });
    await crew.Ada.use('shareProject', beds);
    await crew.Ada.use('projectPart', { part: 1, do: 'take' });
    crew.Ada.system.held = crew.Ben.system.held = true;
    // All within the five seconds from one telling to the next.
    const then = (...counts) => {
        for (const count of counts) { crew.Ada.bot.bag = { white_wool: count }; t.mock.timers.tick(1000); }
        t.mock.timers.tick(5000 - 1000 * counts.length);
        return crew.Ada.told().match(/#1 gather wool, (\d+) of 9/)[1];
    };
    assert.equal(then(3), '3');
    assert.equal(then(2), '3');
    assert.equal(then(3, 2), '4');
    assert.equal(then(3, 2), '5');
});

test('a goal the bag fulfils ticks the part off, a goal that is removed gives it back, and one completed by the Brain is done', async t => {
    const { crew, lists } = projectCrew(t, { Ada: {}, Ben: {} });
    await crew.Ada.use('shareProject', beds);
    for (const part of [1, 2, 3]) await crew.Ada.use('projectPart', { part, do: 'take' });
    crew.Ada.bot.bag = { white_wool: 9 };
    await crew.Ada.use('completeGoal', { name: '#1 gather wool' });
    await crew.Ada.use('removeGoal', { name: '#2 chop wood' });
    await crew.Ada.use('completeGoal', { name: '#3 set up the beds' });
    await settled();
    assert.deepEqual(lists.views()[0].projects[0].parts.map(({ state }) => state), ['done', 'open', 'done']);
});

test('a free bot is offered an open part, once, and one with a goal or a job is not', async t => {
    const { crew, pass } = projectCrew(t, { Ada: {}, Ben: {} });
    await crew.Ada.use('shareProject', { name: 'A well', parts: [{ what: 'dig the well', who: 'Ada' }, { what: 'find a bucket' }] });
    crew.Ada.system.held = true;
    crew.Ben.replies.push(call('projectPart', { part: 2, do: 'take' }));
    await pass(20);
    assert.equal(crew.Ben.asked.filter(text => /is open: #2 find a bucket/.test(text)).length, 1);
    assert.deepEqual(openGoals(crew.Ben), ['#2 find a bucket']);
    assert.ok(!crew.Ada.asked.some(text => /is open/.test(text)));
});

test('a part of a bot that stays away is offered to the other, which carries on with it', async t => {
    const { crew, pass } = projectCrew(t, { Ada: {}, Ben: {} });
    await crew.Ada.use('shareProject', { name: 'A well', parts: [{ what: 'dig the well', who: 'Ada' }] });
    crew.Ada.leave();
    await pass((LIMITS.away - 10_000) / 1000);
    assert.equal(crew.Ben.asked.length, 0);
    crew.Ben.replies.push(call('projectPart', { part: 1, do: 'take' }));
    await pass(40);
    assert.deepEqual(openGoals(crew.Ben), ['#1 dig the well']);
    assert.match(crew.Ben.asked[0], /is open: #1/);
});

test('a part a bot is given makes it a goal and is told to it; one a person takes over ends the goal', async t => {
    const { crew, lists } = projectCrew(t, { Ada: {}, Ben: {} });
    await crew.Ada.use('shareProject', { name: 'A well', parts: [{ what: 'dig the well', who: 'Ben' }] });
    t.mock.timers.tick(300); await settled();
    assert.match(crew.Ben.asked[0], /You were given a part of the shared project "A well": #1/);
    crew.Ada.bot.emit('chat', 'Sam', "I'll dig the well"); crew.Ben.bot.emit('chat', 'Sam', "I'll dig the well");
    t.mock.timers.tick(300); await settled();
    assert.deepEqual(openGoals(crew.Ben), []);
    assert.match(crew.Ben.asked[1], /"#1 dig the well" is no longer yours: Sam has it/);
    assert.deepEqual(lists.views()[0].projects[0].parts.map(({ who, person }) => [who, person]), [['Sam', true]]);
    await crew.Ben.use('projectPart', { part: 1, do: 'player_gives_back' });
    assert.equal(lists.views()[0].projects[0].parts[0].state, 'open');
});

test('a person who has had a part for long is asked once, by one bot', async t => {
    const { crew, pass } = projectCrew(t, { Ada: {}, Ben: {} });
    await crew.Ada.use('shareProject', { name: 'A well', parts: [{ what: 'dig the well', who: 'Sam' }] });
    await pass(LIMITS.quiet / 1000 * 3);
    const asked = ['Ada', 'Ben'].flatMap(name => crew[name].asked);
    assert.equal(asked.length, 1);
    assert.match(asked[0], /Ask Sam once/);
});

test('of their own accord no bot asks a person about their part, but the one whose turn it is, once', async t => {
    const { crew, pass } = projectCrew(t, { Ada: {}, Ben: {} });
    await crew.Ada.use('shareProject', { name: 'A cabin', parts: [{ what: 'chop oak logs', item: 'oak_log', count: 16, who: 'Sam' }] }, 'Sam');
    const NAG = 'The wool is with you, Sam. The oak logs are still short. Want me to chop some?';
    const say = async (name, from = 'system') => { crew[name].replies.push(call('say', { message: NAG })); crew[name].system.wake(from, 'The time is your own.', { kind: 'wish' }); await pass(20); };
    for (const name of ['Ada', 'Ben', 'Ada']) await say(name);
    assert.deepEqual([...new Set([...crew.Ada.said, ...crew.Ben.said])], ['The wool is with you, Sam.']);

    crew.Ada.said.length = crew.Ben.said.length = 0;
    const QUESTION = 'Sam, how are the oak logs coming along?';
    for (const name of ['Ada', 'Ben']) crew[name].agent.prompter.handleRequest = (_role, messages) => Promise.resolve(['', [/Ask Sam once/.test(messages.at(-1).content) || crew[name].eager ? call('say', { message: QUESTION }) : call('wait')]]);
    await pass(LIMITS.quiet / 1000 * 2);
    assert.deepEqual([...crew.Ada.said, ...crew.Ben.said], [QUESTION]);
    for (const name of ['Ada', 'Ben']) { crew[name].eager = true; crew[name].system.wake('system', 'The time is your own.', { kind: 'wish' }); await pass(20); crew[name].eager = false; }
    assert.equal(crew.Ada.said.length + crew.Ben.said.length, 1);
});

test('asked by a person, a bot may speak of that person\'s part', async t => {
    const { crew } = projectCrew(t, { Ada: {}, Ben: {} });
    await crew.Ada.use('shareProject', { name: 'A cabin', parts: [{ what: 'chop oak logs', item: 'oak_log', count: 16, who: 'Sam' }] }, 'Sam');
    crew.Ada.replies.push(call('say', { message: 'Shall I chop the oak logs, then?' }));
    await run(crew.Ada.agent, TURN, source => crew.Ada.system.handleMessage(source, 'I have no axe'), 'Sam');
    assert.deepEqual(crew.Ada.said, ['Shall I chop the oak logs, then?']);
});

test('parts without an amount are asked about once, all together, and what is sent then goes through', async t => {
    const { crew, lists, pass } = projectCrew(t, { Ada: {}, Ben: {} });
    for (const name of ['Ada', 'Ben']) crew[name].bot.registry = { itemsByName: { cobblestone: {}, oak_planks: {}, white_wool: {} } };
    const parts = () => lists.views()[0].projects.at(-1)?.parts.map(({ item, count }) => (item ? `${count} ${item}` : null));
    const vague = [{ what: 'make a floor of oak planks' }, { what: 'get a stack of cobblestone' }, { what: 'gather wool', item: 'wool', count: 9 }, { what: 'build the roof' }];
    await assert.rejects(crew.Ada.use('shareProject', { name: 'A tower', parts: vague }), ({ message }) => {
        assert.match(message, /"make a floor of oak planks" has no item and no count; "get a stack of cobblestone" has no item.*"gather wool" names "wool".*\(there is white_wool\)/);
        assert.doesNotMatch(message, /roof/);
        return true;
    });
    assert.equal(parts(), undefined);
    await crew.Ada.use('shareProject', { name: 'The tower', parts: [vague[0], { ...vague[1], item: 'cobblestone', count: 64 }, { what: 'fetch wool' }, vague[3]] });
    assert.deepEqual(parts(), [null, '64 cobblestone', null, null], 'no second question, also for one put otherwise');
    assert.match(await crew.Ben.use('shareProject', { name: 'The tower', parts: vague }), /on the list already/, 'nothing is asked about what is there');
    await assert.rejects(crew.Ben.use('shareProject', { name: 'The tower', add: true, parts: [{ what: 'get dirt out of the doorway' }] }), /doorway" has no item/);
    await pass(300);
    await crew.Ben.use('shareProject', { name: 'The tower', add: true, parts: [{ what: 'get dirt out of the doorway' }] });
    assert.deepEqual(parts(), [null, '64 cobblestone', null, null, null]);
});

test('when all a person asked for is done, the bot that did the last of it is to tell them', async t => {
    const { crew } = projectCrew(t, { Ada: {}, Ben: {} });
    await crew.Ada.use('shareProject', { name: 'A well', parts: [{ what: 'dig the well', who: 'Ada' }] }, 'Sam');
    assert.match(await crew.Ada.use('projectPart', { part: 1, do: 'done' }), /all of "A well"\. Tell Sam, once/);
    assert.deepEqual(openGoals(crew.Ada), []);
});

test('a line to another bot that only says what the list says is held back', async t => {
    const { crew } = projectCrew(t, { Ada: {}, Ben: {} });
    await crew.Ada.use('shareProject', { ...beds, parts: [{ what: 'gather wool', item: 'white_wool', count: 9, who: 'Ada' }] });
    assert.equal(convoManager.talk.isNews('I have gather wool'), false);
    assert.equal(convoManager.talk.isNews('A creeper blew up our door'), true);
});

test('a part of nobody\'s own is dropped only when a person asks, and what makes no sense is refused with why', async t => {
    const { crew } = projectCrew(t, { Ada: {}, Ben: {} });
    await crew.Ada.use('shareProject', beds, 'Sam');
    await assert.rejects(crew.Ben.use('projectPart', { part: 1, do: 'drop' }), /without a player/);
    await crew.Ben.use('projectPart', { part: 1, do: 'drop' }, 'Sam');
    await assert.rejects(crew.Ben.use('projectPart', { part: 1, do: 'take' }), /no open part #1/);
    await assert.rejects(crew.Ben.use('projectPart', { part: 2, do: 'dance' }), /not to be "dance"/);
    await assert.rejects(crew.Ben.use('projectPart', { part: 2, do: 'stuck' }), /Nobody has #2/);
    await crew.Ada.use('shareProject', { name: 'Beds for everyone', add: true, parts: [{ what: 'dye them red' }] });
    assert.match(crew.Ben.told(), /dye them red/);
});

test('on Bedrock an old name is asked about, and sent again it makes a part to tick off, not one stuck at none', async t => {
    const registry = { version: { type: 'bedrock' }, itemsByName: { wool: {}, white_wool: {}, planks: {}, oak_planks: {}, bed: {} } };
    const { crew, lists, pass } = projectCrew(t, { Ada: {}, Ben: {} });
    for (const name of ['Ada', 'Ben']) crew[name].bot.registry = registry;
    const parts = [{ what: 'gather wool', item: 'wool', count: 9, who: 'Ada' }, { what: 'make planks', item: 'planks', count: 9 }, { what: 'craft beds', item: 'bed', count: 3 }];
    await assert.rejects(crew.Ada.use('shareProject', { name: 'Beds', parts }), /names "wool", which is no item of this game \(there is white_wool\); "make planks" names "planks".*\(there is oak_planks\)\. Send/);
    await crew.Ada.use('shareProject', { name: 'Beds', parts });
    assert.deepEqual(lists.views()[0].projects[0].parts.map(({ item, count }) => [item, count]), [[null, null], [null, null], ['bed', 3]]);
    assert.equal(crew.Ada.goals.active()[0].target, null);
    crew.Ben.bot.bag = { bed: 3 };
    await crew.Ben.use('projectPart', { part: 3, do: 'take' });
    await pass(15); lists.sweep(); await settled();
    assert.equal(lists.views()[0].projects[0].parts[2].state, 'done');
    await crew.Ada.use('projectPart', { part: 1, do: 'done' });
    assert.equal(lists.views()[0].projects[0].parts[0].state, 'done');
});
