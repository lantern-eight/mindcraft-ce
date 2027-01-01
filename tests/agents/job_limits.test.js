// SPDX-License-Identifier: CC0-1.0
// The limits of a job: the Task is told whose they are, the memory reads the job with who it was for, and a limit of the
// bot's own ends with its job, where a player's rule gets through and lasts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TaskAgent } from '../../src/agent/agents/task.js';
import { setSettings } from '../../src/agent/settings.js';
import { call, goalsAtWork } from '../helpers/goals_at_work.js';

const turn = (...calls) => ['', calls];
const job = (args = {}) => call('directTask', { objective: 'Find sheep', constraints: 'Stay within 60 blocks', ...args });

/** What the Task's model is told of a job. */
async function promptOf(directive) {
    setSettings({ agent_max_steps: 3, max_messages: 100 });
    let prompt = null;
    const agent = { name: 'Andy', blocked_actions: [], bot: { inventory: { items: () => [] } }, history: { add: () => Promise.resolve(), save: () => Promise.resolve() },
        routeResponse: () => Promise.resolve(), prompter: { profile: {}, requestTools: (_history, text) => { prompt = text; return Promise.resolve(['', [call('taskDone')]]); } } };
    await new TaskAgent(agent).performTask(directive.objective, directive.constraints, directive);
    return prompt;
}

const BLOCKED = { work_done: false, blocked: true, chat_response: 'None here.' };

/** The jobs a bot gives itself in these turns, as the Task gets them, and what its history has. `ends`: how they end, in turn; the rest are done. */
async function jobsOf(t, replies, play, ends = []) {
    const jobs = [], history = [], at = goalsAtWork(t, { replies });
    at.system.task.performTask = (_objective, _briefing, directive) => { jobs.push(directive); return Promise.resolve(ends.shift() ?? { work_done: true, chat_response: 'Done.' }); };
    at.system.agent.history.add = (who, text) => { history.push([who, text]); return Promise.resolve(); };
    await play(at);
    return { jobs, history };
}

test('the Task of a job nobody asked for reads that its limits are its own, and that nobody approves anything', async () => {
    const prompt = await promptOf({ objective: 'Find sheep', constraints: 'Stay within 60 blocks' });
    assert.match(prompt, /Stay within 60 blocks/);
    assert.match(prompt, /Stay within 60 blocks\nYou gave yourself this job.*limits are your own.*Nobody is waiting to approve/, 'right after the limits');
    assert.match(prompt, /limit with a player's name on it holds/);
});

test('the Task of a job a player asked for reads the player\'s own words, and no more than those are theirs', async () => {
    const prompt = await promptOf({ objective: 'Find sheep', constraints: 'Stay within 60 blocks', asked: { who: 'Sam', text: 'get wool, but never from my pen' } });
    assert.match(prompt, /for Sam, who said: "get wool, but never from my pen"/);
    assert.match(prompt, /Every limit in those words is theirs, and holds\. One that is not.*is your own/);
    assert.doesNotMatch(prompt, /You gave yourself/);
});

const wordsOf = jobs => jobs.map(({ asked }) => asked && [asked.who, asked.text]);
const WOOL = ['Sam', 'get wool, but never from my pen'];

test('a job carries who asked for it and how, and so do the ones that follow from it', async t => {
    for (const goal of [false, true]) {
        t.mock.timers.reset();
        // Given back, the job is tried another way. Done, there is more to do while a goal made of those words is open.
        const first = [...(goal ? [call('addGoal', { name: 'wool' })] : []), job()];
        const { jobs } = await jobsOf(t, [turn(...first), turn(job({ objective: 'Kill the black sheep' }))], async ({ system, pass }) => {
            await system.handleMessage(...WOOL);
            await pass(3);
        }, goal ? [] : [BLOCKED]);
        assert.deepEqual(wordsOf(jobs), [WOOL, WOOL]);
    }
});

test('once what someone asked for is done, what comes next is the bot\'s own', async t => {
    const { jobs, history } = await jobsOf(t, [turn(job({ objective: 'Bring Sam 5 bread' })), turn(call('addGoal', { name: 'slime' }), job({ objective: 'Explore the swamp for slime' }))], async ({ system, goals, pass }) => {
        await system.handleMessage('Sam', 'bring me 5 bread');
        await pass(3);
        assert.equal(goals.getGoal('slime').asker, undefined);
    });
    assert.deepEqual(wordsOf(jobs), [['Sam', 'bring me 5 bread'], null]);
    assert.ok(history.some(([, text]) => text === 'New job, your own idea: Explore the swamp for slime'));
});

test('a job for what someone still has a goal open for carries those words, and not those of an errand done since', async t => {
    for (const goals of [['house'], ['house', 'farm']]) {
        t.mock.timers.reset();
        const wishes = goals.map(name => turn(call('addGoal', { name }), call('wait')));
        const { jobs } = await jobsOf(t, [...wishes, turn(job({ objective: 'Bring Sam 5 bread' })), turn(job({ objective: 'Chop wood' }))], async ({ system, pass }) => {
            for (const name of goals) await system.handleMessage('Sam', `build me a ${name}`);
            await system.handleMessage('Sam', 'bring me 5 bread');
            await pass(3);
        });
        assert.deepEqual(wordsOf(jobs), [['Sam', 'bring me 5 bread'], ['Sam', goals.length > 1 ? '' : 'build me a house']], 'of two such goals it can be either');
    }
});

test('a job taken up again after a short order is for whom it was for before', async t => {
    for (const own of [false, true]) {
        t.mock.timers.reset();
        const dig = job({ objective: 'Dig a tunnel' });
        const { jobs } = await jobsOf(t, [turn(dig), turn(dig)], async ({ system, goals, pass }) => {
            system.task.performSteps = () => Promise.resolve({ work_done: true, results: [] });
            const dug = system.task.performTask;
            system.task.performTask = (...args) => { dug(...args); return new Promise(() => {}); };
            system.task.cancelTask = () => { system.activeTask = null; };
            if (own) { goals.addGoal('tunnel'); await pass(40); } else await system.handleMessage('Sam', 'dig a tunnel, but not under my house');
            system.said = { who: 'Sam', text: 'come here' };
            await system.startSteps([{ action: 'goToPlayer', args: { player_name: 'Sam' } }], 'Sam');
            system.said = null;
            await pass(3);
        });
        assert.deepEqual(wordsOf(jobs), own ? [null, null] : [['Sam', 'dig a tunnel, but not under my house'], ['Sam', 'dig a tunnel, but not under my house']]);
    }
});

test('one the bot gives itself carries nobody\'s, also when someone spoke before', async t => {
    const { jobs } = await jobsOf(t, [turn(call('say', { message: 'Hello!' })), turn(job())], async ({ system, goals, pass }) => {
        await system.handleMessage('Sam', 'hi');
        goals.addGoal('bed');
        await pass(40);
    });
    assert.deepEqual(jobs.map(({ asked }) => asked), [null]);
});

test('the conversation the memory is made of has each job and who it was for, and not its limits', async t => {
    const { history } = await jobsOf(t, [turn(job())], async ({ system, goals, pass }) => {
        goals.addGoal('bed');
        await pass(40);
        system.brain.goals.removeGoal('bed');
        await system.handleMessage('Sam', 'get wool');
    });
    const jobs = history.filter(([, text]) => /^New job/.test(text));
    assert.deepEqual(jobs[0], ['system', 'New job, your own idea: Find sheep']);
});

test('every prompt for the memory says that the limits of a job end with it, and that a player\'s rule is kept by name', () => {
    const base = JSON.parse(readFileSync('profiles/defaults/_default.json', 'utf8')).saving_memory;
    for (const prompt of [base, ...['tools', 'commands'].map(kind => readFileSync(`profiles/defaults/${kind}/saving_memory.xml`, 'utf8'))]) {
        assert.match(prompt, /limits of a job end with (it|the job)/i);
        assert.match(prompt, /player's name/);
    }
});

test('a job that was given back says that its limits can be changed, unless it had none', async t => {
    for (const constraints of ['Stay within 60 blocks', '']) {
        t.mock.timers.reset();
        const { system, goals, asked, pass } = goalsAtWork(t, { replies: [turn(job({ constraints }))], jobs: [{ work_done: false, blocked: true, chat_response: 'No sheep within 60 blocks.' }] });
        goals.addGoal('bed');
        await pass(40);
        assert.equal(system.lastDirective.outcome, 'blocked');
        assert.equal(/that no player set are your own/.test(asked[1]), constraints !== '');
    }
});
