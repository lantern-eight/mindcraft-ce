// SPDX-License-Identifier: CC0-1.0
// Under fair play, model-written code runs in the fair-play code runner, and its loops still check for a stop:
// a loop that never awaits ends at the action's time limit on each of the three ways code is run (!newAction,
// executeCode, generated augments). The runs go in a child process with a time limit of its own, since a loop
// the check missed would hold the thread for good.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const src = file => JSON.stringify(new URL(`../../src/agent/${file}`, import.meta.url).href);
const helper = file => JSON.stringify(new URL(`../helpers/${file}`, import.meta.url).href);

/** Runs an ES module in a child process, killed after `limitMs`, with an agent whose code goes to the fair runner. */
function scenario(body, limitMs = 60000) {
    const code = `
        import { EventEmitter } from 'node:events';
        import Vec3 from 'vec3';
        import { setSettings } from ${src('settings.js')};
        import { ActionManager } from ${src('action_manager.js')};
        import { guardBotActions } from ${src('action_context.js')};
        import { createCodeRunner } from ${src('fairplay/code_runner.js')};
        import { CODE_RUNNER } from ${src('action/points.js')};
        import { answer } from ${helper('slots.js')};
        const bot = Object.assign(new EventEmitter(), { output: '', interrupt_code: false, modes: { pause() {} } });
        guardBotActions(bot);
        const runner = createCodeRunner({ realBot: bot, skills: {}, world: {}, Vec3, perception: {},
            log: (b, message) => { b.output += message + '\\n'; } });
        const agent = { name: 'FairLoopTest', bot,
            prompter: { profile: { code_agent: 'Write the body.' } },
            clearBotLogs() { bot.output = ''; bot.interrupt_code = false; },
            requestInterrupt() { bot.interrupt_code = true; } };
        agent.actions = new ActionManager(agent);
        // As fair play answers it.
        answer(agent, CODE_RUNNER, () => runner.runner);
        const done = value => { console.log('RESULT ' + JSON.stringify(value)); process.exit(0); };
        ${body}`;
    return new Promise((resolve, reject) => {
        execFile(process.execPath, ['--input-type=module', '-e', code], { cwd: ROOT, timeout: limitMs, killSignal: 'SIGKILL' },
            (error, stdout, stderr) => {
                if (error) return reject(new Error(`${error.killed ? 'the generated code never ended' : error.message}\n${stderr}`));
                const line = stdout.split('\n').find(each => each.startsWith('RESULT '));
                if (!line) return reject(new Error(`no result\n${stdout}\n${stderr}`));
                resolve(JSON.parse(line.slice('RESULT '.length)));
            });
    });
}

test('executeCode: a loop that never waits ends at the time limit in the fair runner', async () => {
    const result = await scenario(`
        const { ExecutorCodeAgent } = await import(${src('agents/executor.js')});
        setSettings({ allow_insecure_coding: true, code_timeout_mins: 0.002 });
        done(await new ExecutorCodeAgent(agent)._executeCode('let n = 0;\\nwhile (true) { n++; }'));`);
    assert.match(result, /timed out/);
});

test('!newAction: a loop that never waits ends at the time limit in the fair runner', async () => {
    const result = await scenario(`
        const { Coder } = await import(${src('coder.js')});
        setSettings({ allow_insecure_coding: true, code_timeout_mins: 0.03 });
        let asked = 0;
        agent.prompter.promptCoding = async () => { asked++; return '\\u0060\\u0060\\u0060\\nlet n = await 0; // the lint asks for an await\\nfor (;;) n++;\\n\\u0060\\u0060\\u0060'; };
        agent.prompter.skill_libary = { getAllSkillDocs: async () => [] };
        const coder = new Coder(agent);
        await coder._lintCode('const warm = 1;'); // ESLint's first run is slow; keep it out of the time limit
        let code;
        const ended = await agent.actions.runAction('action:newAction', async () => {
            code = await coder.generateCode({ getHistory: () => [] });
        }, { timeout: 0.03 });
        done({ asked, timedout: ended.timedout, code });`);
    assert.equal(result.asked, 1);
    assert.equal(result.timedout, true);
    assert.equal(result.code, null);
});

test('a generated augment: a loop that never waits ends at the time limit in the fair runner', async () => {
    const result = await scenario(`
        const { CodeAgent } = await import(${src('agents/code.js')});
        setSettings({ allow_insecure_coding: true, code_timeout_mins: 0.002 });
        agent.prompter.requestTools = async () => [JSON.stringify({ is_complete: true, function_body: 'let n = 0;\\ndo n++; while (true);' })];
        const tool = await new CodeAgent(agent).generateAugment({ augment_name: 'spin', description: 'Spins.', parameters: [], task_context: '' });
        done(await tool.execute(agent));`);
    assert.match(result, /timed out/);
});

test('the stop checks read the bot itself, not a bot the code declares for its own use', async () => {
    const result = await scenario(`
        const { main } = runner.runner.compile('(async (bot) => { { let n = 1; const bot = { interrupt_code: true }; while (n < 5) { n++; } return n; } })');
        done(await main());`);
    assert.equal(result, 5);
});
