// SPDX-License-Identifier: CC0-1.0
// CE's three ways to run model-written code, !newAction (Coder), the executeCode tool (ExecutorCodeAgent) and
// generated augments (CodeAgent), all ask codeRunnerFor(agent) for the runner; under fair play it is fair play's,
// its answer to CODE_RUNNER (src/agent/action/points.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { setSettings } from '../../src/agent/settings.js';
import { initModes } from '../../src/agent/modes.js';
import { Coder, codeEnvironment, codeRunnerFor } from '../../src/agent/coder.js';
import { ExecutorCodeAgent } from '../../src/agent/agents/executor.js';
import { CodeAgent, getAugmentRegistry } from '../../src/agent/agents/code.js';
import { fairPlayAsAtStart } from '../helpers/fair_play_at_start.js';
import { fixtureWorld, stubBot, NO_BUDGETS } from '../helpers/fixture_world.js';

function agentWith(custom = {}, build = () => {}) {
    setSettings({ allow_insecure_coding: true, code_timeout_mins: -1, relevant_docs_count: 1 });
    const w = fixtureWorld({ min: [-8, -2, -8], max: [8, 8, 8] });
    w.fill('stone', [-8, 0, -8], [8, 0, 8]);
    build(w);
    const bot = stubBot(w);
    bot._client = new EventEmitter();
    bot._client.write = () => { throw new Error('raw packet sent'); };
    bot.game = { gameMode: 'survival', dimension: 'overworld' };
    const chats = [];
    bot.chat = message => chats.push(message);
    bot.output = '';
    bot.interrupt_code = false;
    const agent = {
        name: 'FairCodeTest', bot, task: null, openChat: () => {},
        prompter: { profile: {}, getInitModes: () => ({}), promptCoding: () => { throw new Error('the model was called'); } },
        actions: {
            runAction: async (label, fn) => { await fn(); return { message: '' }; },
            getBotOutputSummary: () => bot.output,
        },
    };
    initModes(agent);
    fairPlayAsAtStart(agent, {
        config: { fair_play: Object.keys(custom).length ? 'custom' : 'strict', fair_play_custom: custom, host: 'h', port: 1 },
        perceptionOptions: { getStateId: w.getStateId, ...NO_BUDGETS },
    });
    const done = () => bot.emit('end');
    return { agent, bot, chats, done, world: w };
}

test('!newAction code runs with the fair facade, not the raw bot', async () => {
    const { agent, chats, done } = agentWith();
    const coder = new Coder(agent);
    const run = async code => coder._compileCode((await coder._stageCode(code)).src).main();
    assert.deepEqual(await run("return [typeof bot._client, typeof bot.world, typeof agent, typeof process];"),
        ['undefined', 'undefined', 'undefined', 'undefined']);
    await assert.rejects(run("bot.chat('/give @s diamond 64');"), /Slash commands are off/);
    assert.deepEqual(chats, []);
    done();
});

test('executeCode runs with the fair facade, without the real agent or host globals', async () => {
    const { agent, done } = agentWith();
    const result = await new ExecutorCodeAgent(agent)._executeCode(
        "return [Object.keys(agent).join('+'), agent.bot === bot, typeof process, typeof bot._client, typeof skills.collectBlock].join(' ');");
    assert.equal(result, 'name+bot true undefined undefined function');
    done();
});

test('a generated augment runs in the fair runner, keeps named params and args, and writes no module', async () => {
    const { agent, bot, done } = agentWith();
    const codeAgent = new CodeAgent(agent);
    const parameters = [{ name: 'n', type: 'integer', description: 'the number', required: true }];
    const source = codeAgent._buildAugmentSource(parameters,
        "log(bot, (typeof agent === 'undefined' && typeof process === 'undefined' && typeof bot._client === 'undefined') ? `doubled: ${n * 2 + args.n * 0}` : 'escaped');");
    const tool = codeAgent._register('doubleIt', 'Doubles a number.', parameters, source);
    assert.equal(getAugmentRegistry(agent).get('doubleIt'), tool);
    await tool.execute(agent, 21);
    assert.match(bot.output, /doubled: 42/);
    assert.equal(existsSync(path.resolve('src/agent/commands/tools/augments/FairCodeTest-doubleIt.js')), false);
    done();
});

test('a custom switch means the same thing in generated code as it does for commands', async () => {
    // A diamond buried in a lump of stone: hidden under strict, findable when ores_through_walls is on.
    const buried = w => { w.fill('stone', [3, 1, -1], [5, 3, 1]); w.set('diamond_ore', 4, 2, 0); };
    const search = id => `return [bot.findBlocks({ matching: ${id}, maxDistance: 16, count: 5 }).length,
        world.getNearestBlocksWhere(bot, b => b.name === 'diamond_ore', 16, 5).length, bot.blockAt(new Vec3(4, 2, 0))?.name ?? null].join(' ');`;

    const strict = agentWith({}, buried);
    const diamond = strict.world.registry.blocksByName.diamond_ore.id;
    assert.equal(await new ExecutorCodeAgent(strict.agent)._executeCode(search(diamond)), '0 0 ');
    strict.done();

    const xray = agentWith({ ores_through_walls: true }, buried);
    assert.equal(await new ExecutorCodeAgent(xray.agent)._executeCode(search(diamond)), '1 1 diamond_ore');
    xray.done();
});

test('before the bot has spawned, generated code is told nothing rather than raw data', async () => {
    const { agent, bot, done, world } = agentWith({}, w => w.set('diamond_ore', 3, 1, 0)); // in plain view
    const diamond = world.registry.blocksByName.diamond_ore.id;
    const runner = codeRunnerFor(agent);
    assert.equal(runner, agent.fairPlay.codeRunner().runner, 'the fair runner');
    agent.fairPlay.perception = null; // as it is between startup and the first spawn
    const result = await runner.compile(`(async bot => [bot.findBlocks({ matching: ${diamond}, maxDistance: 16, count: 5 }).length,
        bot.blockAt(new Vec3(3, 1, 0)), Object.keys(bot.entities).length])`).main();
    assert.deepEqual(result, [0, null, 0]);
    assert.equal(bot.findBlocks({ matching: diamond, maxDistance: 16, count: 5 }).length, 1, 'the raw bot does know');
    done();
});

test('with generated_code "off", code writing is refused before any model call', async () => {
    const { agent, done } = agentWith({ generated_code: 'off' });
    assert.match(await new Coder(agent).generateCode({ getHistory: () => [] }), /turned off by fair play/);
    assert.match(await new ExecutorCodeAgent(agent).executeTask('anything'), /turned off by fair play/);
    await assert.rejects(new CodeAgent(agent).generateAugment({ augment_name: 'x', description: 'd', parameters: [] }), /turned off/);
    done();
});

test('with generated_code "raw", code runs in CE\'s own sandbox instead of the fair runner (measuring only)', async () => {
    const { agent, done } = agentWith({ generated_code: 'raw' });
    assert.equal(agent.fairPlay.codeRunner(), null);
    const coder = new Coder(agent);
    const compiled = coder._compileCode((await coder._stageCode('return [typeof bot.entity, typeof agent];')).src);
    assert.deepEqual(await compiled.main(), ['object', 'undefined']);
    const raw = coder._compileCode((await coder._stageCode('return typeof bot._client;')).src);
    await assert.rejects(raw.main(), /not available in generated code/);
    done();
});

test('the coding prompt names what the runner in force gives: no mcData, goals or require under fair play', () => {
    const fair = agentWith();
    const told = codeEnvironment(fair.agent);
    assert.match(told, /`bot`.*`skills`.*`world`.*`Vec3`.*`log\(bot, message\)`/);
    assert.doesNotMatch(told, /mcData|goals|require/);
    fair.done();
    const raw = agentWith({ generated_code: 'raw' });
    assert.match(codeEnvironment(raw.agent), /`mcData`.*`goals`.*`require` for these packages and no others: minecraft-data/);
    raw.done();
});

test('code in the fair runner stops at the next statement once the action is stopped, not only at a loop', async () => {
    const { agent, bot, done } = agentWith();
    const compiled = codeRunnerFor(agent).compile(`(async bot => {
        log(bot, 'first');
        log(bot, 'second');
    })`);
    bot.interrupt_code = true;
    await compiled.main();
    assert.match(bot.output, /first/);
    assert.match(bot.output, /Code interrupted/);
    assert.doesNotMatch(bot.output, /second/);
    done();
});
