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
    for (const text of ['hi everyone', 'hey guys, look at this', 'anyone got food?', 'everybody come here', 'hello all'])
        assert.equal(calledIn(text, NAMES).everyone, true, text);
    for (const text of ['kill all the zombies', 'does everyone like it', 'that is all']) assert.equal(calledIn(text, NAMES).everyone, false, text);
});

function listening({ online = [], bots = [], distances = {} } = {}) {
    let now = 1_000_000;
    const listener = createListener({ me: 'Andy', now: () => now, online: () => online, isBot: name => bots.includes(name),
        apart: (a, b) => distances[`${a}-${b}`] ?? distances[`${b}-${a}`] ?? null });
    return { listener, hear: (speaker, text) => listener.judge(speaker, text).for, pass: seconds => { now += seconds * 1000; } };
}

test('alone with one player, everything they say is for the bot', () => {
    const { hear } = listening({ online: ['Sam'] });
    for (const text of ['come here', 'nice weather', 'give Bob iron', 'Andy?']) assert.equal(hear('Sam', text), 'me', text);
});

test('talk between two players is left alone, until one of them turns to the bot', () => {
    const { listener, hear } = listening({ online: ['Sam', 'Bob'] });
    assert.equal(hear('Sam', 'Bob, did you see the end city?'), 'other');
    assert.equal(hear('Bob', 'yeah it was huge'), 'maybe', 'most likely an answer to Sam');
    assert.match(listener.judge('Bob', 'and the ship').why, /Bob and Sam/);
    assert.equal(hear('Bob', 'andy can you make bread'), 'me');
    assert.equal(hear('Bob', 'a lot of it'), 'me', 'and goes on with the bot');
    assert.equal(hear('Sam', 'did Andy make that?'), 'me', 'its name is enough');
});

test('talk between others is over after a while', () => {
    const { hear, pass } = listening({ online: ['Sam', 'Bob'] });
    hear('Sam', 'Bob, over here');
    pass(120);
    assert.equal(hear('Sam', 'come here'), 'me');
});

test('a player the bot has just answered goes on talking with it', () => {
    const { listener, hear } = listening({ online: ['Sam', 'Max'], bots: ['Max'], distances: { 'Sam-Andy': 20, 'Sam-Max': 3 } });
    assert.equal(hear('Sam', 'come here'), 'other', 'Max stands nearer');
    listener.talkedWith('Sam');
    assert.equal(hear('Sam', 'and bring the pickaxe'), 'me');
});

test('of several bots, the one called answers, or else the one nearest to the player', () => {
    const at = distances => listening({ online: ['Sam', 'Max', 'Eve'], bots: ['Max', 'Eve'], distances });
    assert.equal(at({}).hear('Sam', 'Max, get wood'), 'other');
    assert.equal(at({}).hear('Sam', 'Andy, get wood'), 'me');
    assert.equal(at({}).hear('Sam', 'hello everyone'), 'me');
    assert.equal(at({ 'Sam-Andy': 4, 'Sam-Max': 9 }).hear('Sam', 'get wood'), 'me', 'Eve is nowhere in sight');
    assert.equal(at({ 'Sam-Andy': 9, 'Sam-Max': 4 }).hear('Sam', 'get wood'), 'other');
    assert.equal(at({ 'Sam-Max': 4 }).hear('Sam', 'get wood'), 'other', 'a player out of sight has nobody near but the others');
    const { hear } = at({ 'Sam-Andy': 4, 'Sam-Max': 9 });
    assert.equal(hear('Sam', 'Max, get wood'), 'other');
    assert.equal(hear('Sam', 'and stone too'), 'other', 'Sam is talking with Max');
});

test('what another bot says in chat is for the people it answers', () => {
    const { hear } = listening({ online: ['Sam', 'Max'], bots: ['Max'] });
    assert.equal(hear('Max', 'On my way, Sam.'), 'other');
    assert.equal(hear('Max', 'Andy is slow today'), 'other');
});
