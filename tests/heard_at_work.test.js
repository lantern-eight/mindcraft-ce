// SPDX-License-Identifier: CC0-1.0
// What is said to a bot without a Brain while it is at work reaches that work: it answers and goes on, or changes course.
import test from 'node:test';
import assert from 'node:assert/strict';
import { agentAtWork, call, until } from './helpers/brain_at_work.js';
import { GO_ON } from '../src/agent/agents/hearing.js';
import convoManager from '../src/agent/conversation.js';

/**
 * An agent whose actions last until the test ends them (`finish`), or are over at once but for the names in `slow`.
 * `said`: [to whom, words] for all it says.
 */
function atWork(t, replies, { slow = [], settings } = {}) {
    const work = agentAtWork(t, { mode: 'native', replies: { conversation: replies }, settings });
    const said = [], ran = [];
    let end = null;
    work.agent.routeResponse = async (to, words) => { said.push([to, words]); return 'chat'; };
    work.agent.actions.runAction = async label => {
        const name = label.replace('action:', '');
        ran.push(name);
        if (slow.includes(name)) await new Promise(resolve => { end = resolve; });
        return { status: 'ok', text: 'Done.', success: true, message: 'Done.' };
    };
    const at = name => until(() => ran.at(-1) === name && end);
    return { ...work, said, ran, at, finish: () => { const done = end; end = null; done(); },
        tell: (words, who = 'Steve') => work.agent.handleMessage(who, words),
        /** The turns the model was sent the nth time. */
        sent: n => work.asked[n].messages };
}
const stay = (seconds = 5) => call('stay', { type: seconds }, `stay-${seconds}`);
const away = call('moveAway', { distance: 5 });

test('a question asked during the work is answered at its next step, and the work goes on', async t => {
    const work = atWork(t, [['On it.', [stay()]], ['Two more to go.', [away]], ['All done.', []]], { slow: ['stay'] });
    const first = work.tell('Light the path.');
    await work.at('stay');
    const second = work.tell('How many are left?');
    assert.equal(work.asked.length, 1, 'no second answer beside the work');
    work.finish();
    await Promise.all([first, second]);
    assert.equal(work.asked.length, 3, 'and none after it');
    assert.match(work.sent(1).at(-1).content, /^Steve: How many are left\?\n\nThat was said to you while you are at work/);
    assert.equal(work.sent(1).filter(turn => turn.content.includes('How many are left?')).length, 1);
    assert.deepEqual(work.ran, ['stay', 'moveAway']);
    assert.deepEqual(work.said, [['Steve', 'Two more to go.'], ['Steve', 'All done.']]);
});

test('the calls still to come wait for a person who speaks, and questions do not', async t => {
    const come = call('goToPlayer', { player_name: 'Alex', closeness: 3 });
    const work = atWork(t, [['', [stay(), away, call('modes')]], ['Coming!', [come]], ['Here I am.', []]], { slow: ['stay'] });
    const all = [work.tell('Clear the field.')];
    await work.at('stay');
    all.push(work.tell('Leave that and come here!', 'Alex'));
    work.finish();
    await Promise.all(all);
    const results = work.sent(1).filter(turn => turn.role === 'tool');
    assert.deepEqual(results.map(turn => turn.tool_call_id), ['stay-5', 'moveAway-call', 'modes-call'], 'each call has its result');
    assert.match(results[1].content, /^\[blocked: spoken_to\] This call was NOT executed: someone spoke to you/);
    assert.doesNotMatch(results[2].content, /NOT executed/);
    assert.deepEqual(work.ran, ['stay', 'goToPlayer']);
    assert.deepEqual(work.said, [['Alex', 'Coming!'], ['Steve', 'Here I am.']]);
});

test('an answer in words alone does not end the work', async t => {
    const work = atWork(t, [['', [stay()]], ['Doing fine, thanks.', []], ['', [away]], ['All done.', []]], { slow: ['stay'] });
    const all = [work.tell('Clear the field.')];
    await work.at('stay');
    all.push(work.tell('How are you?'));
    work.finish();
    await Promise.all(all);
    assert.equal(work.sent(2).at(-1).content, GO_ON);
    assert.deepEqual(work.ran, ['stay', 'moveAway']);
    assert.deepEqual(work.said.map(([, words]) => words), ['Doing fine, thanks.', 'All done.']);
});

test('what comes in as the work ends is answered next, once for all who spoke', async t => {
    let release;
    const last = new Promise(resolve => { release = resolve; });
    const work = atWork(t, [['', [away]], last, ['It is noon, and yes.', []]]);
    const all = [work.tell('Clear the field.')];
    await until(() => work.asked.length === 2);
    all.push(work.tell('What time is it?'), work.tell('And is it sunny?', 'Alex'));
    release(['All done.', []]);
    await Promise.all(all);
    assert.equal(work.asked.length, 3);
    assert.ok(['What time is it?', 'And is it sunny?'].every(words => work.sent(2).some(turn => turn.content.includes(words))));
    assert.deepEqual(work.said, [['Steve', 'All done.'], ['Alex', 'It is noon, and yes.']]);
});

test('someone who never stops talking does not keep the work from going on', async t => {
    const work = atWork(t, [], { settings: { max_commands: -1, agent_max_steps: 20 } });
    let n = 0;
    const talk = [];
    work.agent.prompter.promptTools = async messages => {
        work.asked.push({ messages: [...messages] });
        if (++n > 7) return ['Done.', []];
        talk.push(work.tell(`Line ${n}`));
        await new Promise(setImmediate); // a model takes its time
        return ['', [call('stay', { type: n }, `stay-${n}`)]];
    };
    await work.tell('Clear the field.');
    await Promise.all(talk);
    assert.deepEqual(work.ran, Array(6).fill('stay'), 'only the first call waits');
});

test('another bot is answered too, and nothing waits for it', async t => {
    t.mock.method(convoManager, 'isOtherAgent', name => name === 'Buddy');
    const work = atWork(t, [['', [stay(), away]], ['I have four logs.', [stay(6)]], ['All done.', []]], { slow: ['stay'] });
    const all = [work.tell('Clear the field.')];
    await work.at('stay');
    all.push(work.tell('How many logs have you?', 'Buddy'));
    work.finish();
    await until(() => work.ran.length === 3);
    work.finish();
    await Promise.all(all);
    assert.deepEqual(work.ran, ['stay', 'moveAway', 'stay']);
    assert.deepEqual(work.said, [['Buddy', 'I have four logs.'], ['Steve', 'All done.']]);
});

test('words that come later are for whoever the work is for as well', async t => {
    t.mock.method(convoManager, 'isOtherAgent', name => name === 'Buddy');
    const work = atWork(t, [['', [stay()]], ['', [away]], ['All done.', []]], { slow: ['stay'] });
    const all = [work.tell('Clear the field.')];
    await work.at('stay');
    all.push(work.tell('I have four logs.', 'Buddy'));
    work.finish();
    await Promise.all(all);
    assert.deepEqual(work.said, [['Buddy', 'All done.'], ['Steve', 'All done.']]);
});

test('a bot that follows or stays for good hears what is said, and goes on with it meanwhile', async t => {
    for (const [name, args] of [['followPlayer', { player_name: 'Steve', follow_dist: 3 }], ['stay', { type: -1 }]]) {
        const work = atWork(t, [['', [call(name, args)]], ['I am well.', []]], { slow: [name] });
        const begin = work.agent.actions.runAction;
        if (name === 'followPlayer') work.agent.actions.runAction = (label, ...rest) => {
            Object.assign(work.agent.actions, { resume_func: () => {}, resume_name: label });
            return begin(label, ...rest);
        };
        const first = work.tell('Go on then.');
        await work.at(name);
        await Promise.all([first, work.tell('How are you?')]);
        assert.match(work.sent(1).findLast(turn => turn.role === 'tool').content, /^Begun\. It goes on/);
        assert.equal(work.asked.length, 2, 'it is not told to go on with what goes on by itself');
        assert.deepEqual(work.ran, [name]);
        assert.deepEqual(work.said, [['Steve', 'I am well.']]);
    }
});

test('a stop ends the work with all that was said during it', async t => {
    const work = atWork(t, [['', [stay()]]], { slow: ['stay'] });
    const all = [work.tell('Clear the field.')];
    await work.at('stay');
    all.push(work.tell('How are you?'), work.tell('stop'));
    work.finish();
    await Promise.all(all);
    assert.equal(work.asked.length, 1);
    assert.deepEqual(work.said, [['Steve', 'Stopped.']]);
    await work.tell('Go on.');
    assert.deepEqual(work.said.at(-1), ['Steve', 'Done.'], 'and the next thing said is heard');
});

test('what is said while stopped work is still ending is answered', async t => {
    const work = atWork(t, [['', [stay()]], ['Coming.', []]], { slow: ['stay'] });
    const all = [work.tell('Clear the field.')];
    await work.at('stay');
    await work.tell('stop');
    all.push(work.tell('Come here.'));
    work.finish();
    await Promise.all(all);
    assert.deepEqual(work.said, [['Steve', 'Stopped.'], ['Steve', 'Coming.']]);
});

test('when the request fails, what was said in it is asked about once more', async t => {
    t.mock.method(console, 'warn', () => {});
    const work = atWork(t, [['', [stay()]], new Error('no connection'), ['I am well.', []]], { slow: ['stay'] });
    const all = [work.tell('Clear the field.')];
    await work.at('stay');
    all.push(work.tell('How are you?', 'Alex'));
    work.finish();
    await Promise.all(all);
    assert.deepEqual(work.said.at(-1), ['Alex', 'I am well.']);
});

test('what the system says waits for the work to end', async t => {
    const work = atWork(t, [['', [stay()]], ['All done.', []], ['Noted.', []]], { slow: ['stay'] });
    const all = [work.tell('Clear the field.')];
    await work.at('stay');
    all.push(work.tell('A wolf bit you.', 'system'));
    work.finish();
    await Promise.all(all);
    assert.doesNotMatch(work.sent(1).at(-1).content, /wolf/);
    assert.equal(work.asked.length, 3);
});

test('a goal the bot prompts itself with is no reason to leave a player without an answer', async t => {
    const work = atWork(t, [['', [stay()]], ['Hello Steve!', [away]], ['That is the first row.', []]], { slow: ['stay'] });
    const all = [work.agent.handleMessage('system', 'Work on your goal.', -1)];
    await work.at('stay');
    all.push(work.tell('Hello!'));
    work.finish();
    await Promise.all(all);
    assert.equal(work.asked.length, 3);
    assert.deepEqual(work.ran, ['stay', 'moveAway']);
    assert.deepEqual(work.said[0], ['Steve', 'Hello Steve!']);
});

test('what the decision model takes for someone else does not reach the work, and its stop ends it', async t => {
    const work = atWork(t, [['', [stay()]], ['All done.', []]], { slow: ['stay'] });
    work.agent.decisions = { enabled: true, config: { min_probability: 0.8 },
        triage: async (_who, words) => (/Alex/.test(words) ? { addressed: 0.1 } : { addressed: 0.9, intent: /enough/.test(words) ? 'stop' : 'chat' }) };
    const first = work.tell('Clear the field.');
    await work.at('stay');
    await work.tell('Alex, look at this.');
    await work.tell('That is enough of it.');
    work.finish();
    await first;
    assert.equal(work.asked.length, 1);
    assert.deepEqual(work.said, [['Steve', 'Stopped.']]);
});
