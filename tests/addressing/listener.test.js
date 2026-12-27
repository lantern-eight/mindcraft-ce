// SPDX-License-Identifier: CC0-1.0
// Who a line of open chat is for: by the name it calls, by who was talking with whom, and by which bot stands nearest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calledIn } from '../../src/agent/addressing/names.js';
import { createListener } from '../../src/agent/addressing/listener.js';

const NAMES = ['Andy', 'Bob', 'Sam_1987', 'Rosa'];
const called = text => calledIn(text, NAMES).called;

test('whoever a line speaks to by name is called: at its start, after a greeting, or at its end', () => {
    for (const text of ['Andy come here', 'andy, come here', '@Andy stop', 'hey Andy! got any iron?', 'ok thanks andy', 'come here, andy', 'come here andy', 'good job Andy!', 'Andy?'])
        assert.deepEqual(called(text), ['Andy'], text);
    assert.deepEqual(called('sam come look'), ['Sam_1987'], 'without the numbers of a gamertag');
    assert.deepEqual(called('Andy and Bob, follow me'), ['Andy', 'Bob']);
});

test('a name that is only spoken of calls nobody', () => {
    for (const text of ['go help Bob', 'give Bob 10 iron', 'follow bob', 'where is Bob', 'Bob is a thief', "Bob's house is nice", 'Bob said you have iron', 'take this to Bob', 'have you seen Rosa?', 'bobbing for apples'])
        assert.deepEqual(called(text), [], text);
    assert.deepEqual(calledIn('go help Bob', NAMES).named, ['Bob']);
    assert.deepEqual(called('Andy, give Bob 10 iron'), ['Andy']);
    assert.deepEqual(called('Bob, ask Andy for iron'), ['Bob']);
});

test('a line can call everyone', () => {
    for (const text of ['hi everyone', 'hey guys, look at this', 'anyone got food?', 'anyone got food', 'everybody come here', 'hello all', 'everyone!', 'guys look', 'yall ready',
        'come here everyone', 'follow me guys', 'good morning everyone', 'thanks guys', 'ok, everyone', 'everyone, dinner is ready', 'everyone ready?', 'stay here, all'])
        assert.equal(calledIn(text, NAMES).everyone, true, text);
    for (const text of ['kill all the zombies', 'does everyone like it', 'that is all', 'everyone knows that', 'everybody was at the mine', 'so everyone died', 'I like everyone', 'kill everyone',
        'give bread to everyone', 'anybody can do that', 'eat it all', 'come here all of a sudden'])
        assert.equal(calledIn(text, NAMES).everyone, false, text);
});

test('a name of several words is called like any other', () => {
    const names = ['Andy', 'Cool Guy 77', 'Cool Guy', 'Some-One'];
    assert.deepEqual(calledIn('Cool Guy 77, come here', names).called, ['Cool Guy 77']);
    assert.deepEqual(calledIn('cool guy come here', ['Andy', 'Cool Guy 77']).called, ['Cool Guy 77'], 'without the numbers');
    assert.deepEqual(calledIn('thanks Cool Guy', names).called, ['Cool Guy']);
    assert.deepEqual(calledIn('hey Some-One!', names).called, ['Some-One']);
    assert.deepEqual(calledIn('give Cool Guy 77 some iron', names), { called: [], named: ['Cool Guy 77'], everyone: false, shared: null });
    assert.deepEqual(calledIn('what a cool guy77', names).named, []);
    assert.deepEqual(calledIn('andy come here', ['Andy2', 'Andy']).called, ['Andy'], 'the name as written before a longer one');
});

/**
 * One bot's listener. `table`: what the bots tell of the speaker, as the MindServer hands it out; without it each goes by
 * what it sees itself.
 */
function listening({ me = 'Andy', online = [], bots = [], distances = {}, table = null } = {}) {
    let now = 1_000_000;
    const listener = createListener({ me, now: () => now, online: () => online, isBot: name => bots.includes(name), howNear: speaker => Promise.resolve(table?.(speaker) ?? null),
        apart: (a, b) => distances[`${a}-${b}`] ?? distances[`${b}-${a}`] ?? null });
    return { listener, hear: async (speaker, text) => (await listener.judge(speaker, text)).for, pass: seconds => { now += seconds * 1000; } };
}

test('a short form that fits several names calls none of them for sure', () => {
    const names = ['Andy_1', 'Andy_2', 'Cool Guy 7', 'Cool Guy 77'];
    assert.deepEqual(calledIn('andy come here', names), { called: [], named: [], everyone: false, shared: { names: ['Andy_1', 'Andy_2'], called: true } });
    assert.deepEqual(calledIn('hey cool guy!', names).shared, { names: ['Cool Guy 7', 'Cool Guy 77'], called: true });
    assert.equal(calledIn('give andy some iron', names).shared.called, false);
    assert.deepEqual(calledIn('Andy_2, come here', names), { called: ['Andy_2'], named: ['Andy_2'], everyone: false, shared: null });
    assert.deepEqual(calledIn('andy come here', ['Andy_1', 'Andy']).called, ['Andy']);
});

test('a name with letters after its numbers is called by the word it starts with', () => {
    const names = ['Andy', 'robin22xy', 'come2me', 'What_a_Guy'];
    for (const text of ['Robin,hi', 'robin come here', 'thanks robin']) assert.deepEqual(calledIn(text, names).called, ['robin22xy'], text);
    assert.deepEqual(calledIn('give robin some iron', names), { called: [], named: ['robin22xy'], everyone: false, shared: null });
    for (const text of ['come here', 'what is that', 'a robin sang']) assert.deepEqual(calledIn(text, names.filter(name => name !== 'robin22xy')).named, [], text);
    assert.deepEqual(calledIn('robin, come', ['robin22xy', 'Robin_7']).shared, { names: ['robin22xy', 'Robin_7'], called: true });
});

test('of two bots that go by the same short name one answers, the nearest', async () => {
    const table = () => ({ Andy_1: { spoke: null, distance: 20 }, Andy_2: { spoke: null, distance: 6 }, Max: { spoke: null, distance: 2 } });
    const names = ['Andy_1', 'Andy_2', 'Max'];
    for (const [me, whom] of [['Andy_1', 'other'], ['Andy_2', 'me'], ['Max', 'other']]) {
        const { hear } = listening({ me, online: ['Sam', ...names.filter(name => name !== me)], bots: names, table });
        assert.equal(await hear('Sam', 'andy come here'), whom, me);
        assert.equal(await hear('Sam', 'get andy some iron'), whom, me);
    }
    const { hear } = listening({ me: 'Max', online: ['Sam', 'Bob_1', 'Bob_2'], bots: ['Max'] });
    assert.equal(await hear('Sam', 'bob come here'), 'other', 'one of two players');
});

test('alone with one player, everything they say is for the bot', async () => {
    const { hear } = listening({ online: ['Sam'] });
    for (const text of ['come here', 'nice weather', 'give Bob iron', 'Andy?']) assert.equal(await hear('Sam', text), 'me', text);
});

test('talk between two players is left alone, until one of them turns to the bot', async () => {
    const { listener, hear } = listening({ online: ['Sam', 'Bob'] });
    assert.equal(await hear('Sam', 'Bob, did you see the end city?'), 'other');
    assert.equal(await hear('Bob', 'yeah it was huge'), 'maybe', 'most likely an answer to Sam');
    assert.match((await listener.judge('Bob', 'and the ship')).why, /Bob and Sam/);
    assert.equal(await hear('Bob', 'andy can you make bread'), 'me');
    assert.equal(await hear('Bob', 'a lot of it'), 'me', 'and goes on with the bot');
    assert.equal(await hear('Sam', 'did Andy make that?'), 'me', 'its name is enough');
});

test('talk between others is over after a while', async () => {
    const { hear, pass } = listening({ online: ['Sam', 'Bob'] });
    await hear('Sam', 'Bob, over here');
    pass(120);
    assert.equal(await hear('Sam', 'come here'), 'me');
});

test('a command is no talk: neither the name it ends in nor a talk with someone else keeps it from the bot', async () => {
    const { hear } = listening({ online: ['Sam', 'Bob'] });
    assert.equal(await hear('Sam', '!goToPlayer Bob'), 'me');
    await hear('Sam', 'Bob, over here');
    assert.equal(await hear('Sam', '!followPlayer("Bob", 3)'), 'me');
    const several = listening({ online: ['Sam', 'Bob', 'Max'], bots: ['Max'], distances: { 'Sam-Andy': 9, 'Sam-Max': 4 } });
    assert.equal(await several.hear('Sam', '!goToPlayer Andy'), 'other', 'the nearest bot takes it');
});

test('a player the bot has just answered goes on talking with it', async () => {
    const { listener, hear } = listening({ online: ['Sam', 'Max'], bots: ['Max'], distances: { 'Sam-Andy': 20, 'Sam-Max': 3 } });
    assert.equal(await hear('Sam', 'come here'), 'other', 'Max stands nearer');
    listener.talkedWith('Sam');
    assert.equal(await hear('Sam', 'and bring the pickaxe'), 'me');
});

test('of several bots, the one called answers, or else the one nearest to the player', async () => {
    const at = distances => listening({ online: ['Sam', 'Max', 'Eve'], bots: ['Max', 'Eve'], distances });
    assert.equal(await at({}).hear('Sam', 'Max, get wood'), 'other');
    assert.equal(await at({}).hear('Sam', 'Andy, get wood'), 'me');
    assert.equal(await at({}).hear('Sam', 'hello everyone'), 'me');
    assert.equal(await at({ 'Sam-Andy': 4, 'Sam-Max': 9 }).hear('Sam', 'get wood'), 'me', 'Eve is nowhere in sight');
    assert.equal(await at({ 'Sam-Andy': 9, 'Sam-Max': 4 }).hear('Sam', 'get wood'), 'other');
    assert.equal(await at({ 'Sam-Max': 4 }).hear('Sam', 'get wood'), 'other', 'a player out of sight has nobody near but the others');
    const { hear } = at({ 'Sam-Andy': 4, 'Sam-Max': 9 });
    assert.equal(await hear('Sam', 'Max, get wood'), 'other');
    assert.equal(await hear('Sam', 'and stone too'), 'other', 'Sam is talking with Max');
});

/** Three bots that tell each other of the speaker, each with its own distance to them. */
function together(distances) {
    const names = Object.keys(distances), all = {};
    const table = speaker => Object.fromEntries(names.map(name => [name, all[name].listener.nearnessOf(speaker)]));
    for (const me of names) all[me] = listening({ me, online: ['Sam', 'Bob', ...names], bots: names, table,
        distances: { [`Sam-${me}`]: distances[me] } });
    return { all, answering: async text => {
        // Told to all before any of them has judged, as one line of chat is.
        const verdicts = await Promise.all(names.map(async name => [name, (await all[name].listener.judge('Sam', text)).for]));
        return verdicts.filter(([, whom]) => whom !== 'other').map(([name]) => name);
    } };
}

test('whatever each of them sees, one bot answers a line that names nobody', async () => {
    assert.deepEqual(await together({ Andy: null, Max: 12, Eve: 5 }).answering('get wood'), ['Eve']);
    assert.deepEqual(await together({ Andy: null, Max: null, Eve: null }).answering('get wood'), ['Andy'], 'Sam is out of everyone\'s sight');
    assert.deepEqual(await together({ Max: 5, Andy: 5 }).answering('get wood'), ['Andy'], 'as near as each other');
});

test('a player who walks over to another bot goes on with the one they were talking with', async () => {
    const { all, answering } = together({ Andy: 3, Max: 12, Eve: null });
    assert.deepEqual(await answering('get wood'), ['Andy']);
    all.Max.listener.nearnessOf = () => ({ spoke: null, distance: 1 });
    all.Andy.listener.nearnessOf = (of => speaker => ({ ...of(speaker), distance: 40 }))(all.Andy.listener.nearnessOf);
    assert.deepEqual(await answering('and stone too'), ['Andy']);
});

test('of two bots a player spoke with, the later one answers', async () => {
    const { all, answering } = together({ Andy: 3, Max: 12 });
    assert.deepEqual(await answering('get wood'), ['Andy']);
    for (const { pass } of Object.values(all)) pass(10);
    all.Max.listener.talkedWith('Sam'); // whispered, which Andy never heard
    assert.deepEqual(await answering('how is it going'), ['Max']);
});

test('a line to everyone is answered by all, and makes nobody the one that is talked with', async () => {
    const { all, answering } = together({ Andy: 9, Max: 4 });
    assert.deepEqual(await answering('hi everyone'), ['Andy', 'Max']);
    for (const { listener } of Object.values(all)) listener.answered('Sam');
    assert.deepEqual(await answering('what are you up to'), ['Max']);
});

test('a line that may be for someone else is weighed by one bot only', async () => {
    const { all, answering } = together({ Andy: 9, Max: 4 });
    assert.deepEqual(await answering('Bob, look at this'), []);
    assert.equal((await all.Max.listener.judge('Sam', 'nice, right')).for, 'maybe');
    assert.deepEqual(await answering('nice, right'), ['Max']);
});

test('a bot that does not tell of itself is not waited for', async () => {
    const table = () => ({ Andy: { spoke: null, distance: 30 }, Max: null });
    assert.equal(await listening({ online: ['Sam', 'Max'], bots: ['Max'], distances: { 'Sam-Max': 2, 'Sam-Andy': 30 }, table }).hear('Sam', 'get wood'), 'me');
});

test('what another bot says in chat is for the people it answers', async () => {
    const { hear } = listening({ online: ['Sam', 'Max'], bots: ['Max'] });
    assert.equal(await hear('Max', 'On my way, Sam.'), 'other');
    assert.equal(await hear('Max', 'Andy is slow today'), 'other');
});
