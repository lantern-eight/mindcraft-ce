// SPDX-License-Identifier: CC0-1.0
// Installing fair play on an agent: the cheat-mode lock, the slash-command guard, the operator and
// game-mode watch, and the spawn-time wiring of perception and the world queries.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import Vec3 from 'vec3';
import { initModes } from '../../src/agent/modes.js';
import { getCommand } from '../../src/agent/commands/index.js';
import * as world from '../../src/agent/library/world.js';
import { worldQueries } from '../../src/agent/library/world_queries.js';
import { withAction } from '../../src/agent/action_context.js';
import { withinAttackReach } from '../../src/agent/library/attack_reach.js';
import { ask } from '../../src/agent/framework/index.js';
import { KEY_WALK } from '../../src/agent/body/points.js';
import { DIG_DOWN_STAIRS } from '../../src/agent/library/points.js';
import { installFairPlay, lockModes, watchPermissions } from '../../src/agent/fairplay/install.js';
import { fairPlayAsAtStart } from '../helpers/fair_play_at_start.js';
import { installWorldMemory } from '../../src/agent/memory/install.js';
import { tempDir } from '../helpers/temp_dir.js';
import { fairQueries, fairPlayOf } from '../../src/agent/fairplay/fair_queries.js';
import { kernelOf } from '../../src/agent/framework/index.js';
import { makeChatGuard, guardChat, chatPieces, cleanChat, runsAsCommand } from '../../src/agent/fairplay/chat_guard.js';
import { Agent } from '../../src/agent/agent.js';
import { serverProxy } from '../../src/agent/mindserver_proxy.js';
import { setSettings } from '../../src/agent/settings.js';
import { resolvePolicy } from '../../src/agent/fairplay/policy.js';
import { withSearchHint, SEARCH_HINT, SEARCH_HINT_NO_MEMORY } from '../../src/agent/fairplay/commands.js';
import { fixtureWorld, stubBot, NO_BUDGETS } from '../helpers/fixture_world.js';
import { attach } from '../helpers/attach.js';
import { recallCommand } from '../../src/agent/memory/commands.js';
import { actionsOver } from '../helpers/actions.js';
import { readByModel } from '../../src/agent/turn/result.js';

const STRICT = resolvePolicy({ fair_play: 'strict' });
const quiet = () => {};

function agentWithModes(initial) {
    const agent = { bot: {}, task: null, prompter: { getInitModes: () => initial } };
    initModes(agent);
    return agent;
}

test('cheat mode stays off whether the profile, the model, a player, or code asks', async () => {
    const agent = agentWithModes({ cheat: true, hunting: false }); // a god_mode-style profile
    assert.equal(agent.bot.modes.isOn('cheat'), true);
    attach(agent, ctx => lockModes(ctx, STRICT, quiet));
    assert.equal(agent.bot.modes.isOn('cheat'), false, 'the profile setting is undone');
    assert.equal(agent.bot.modes.setOn('cheat', true), false);
    agent.bot.modes.loadJson({ cheat: true });
    assert.equal(agent.bot.modes.isOn('cheat'), false);
    agent.bot.modes.setOn('hunting', true);
    assert.equal(agent.bot.modes.isOn('hunting'), true, 'other modes still work');
    // !setMode is how both the model and a player in chat would try; it now says it was refused.
    const reply = await getCommand('!setMode').perform(agent, 'cheat', true);
    assert.match(reply, /can't be turned on/);
    assert.equal(agent.bot.modes.isOn('cheat'), false);
});

test('with cheat_mode allowed by a custom policy, the lock stays out of the way', () => {
    const agent = agentWithModes({ cheat: false });
    attach(agent, ctx => lockModes(ctx, resolvePolicy({ fair_play: 'custom', fair_play_custom: { cheat_mode: true } }), quiet));
    agent.bot.modes.setOn('cheat', true);
    assert.equal(agent.bot.modes.isOn('cheat'), true);
});

test('only whispers get through as slash commands; a leading space hides none', () => {
    const guard = makeChatGuard(STRICT);
    // Java servers before 1.19 trim chat before they look for the '/', so ' /give' runs there.
    const verdicts = ['/give @s diamond 64', '/tp 0 100 0', '/skin clear', '/tell Alex hi', '/TELL Alex hi',
        '/minecraft:msg Alex hi', ' /give @s diamond', 'hello there'].map(m => guard(m).allowed);
    assert.deepEqual(verdicts, [false, false, false, true, true, true, false, true]);
    assert.deepEqual(guard('  /tell Alex hi'), { allowed: true, message: '/tell Alex hi' }, 'sent as the command it is');
    assert.equal(makeChatGuard(resolvePolicy({ fair_play: 'custom', fair_play_custom: { slash_commands: true } }))('/tp 0 0 0').allowed, true);

    const sent = [];
    const bot = { chat: message => sent.push(message) };
    attach(bot, ctx => guardChat(ctx, guard, quiet));
    bot.chat('/skin clear');
    bot.chat('hi');
    bot.chat('/tell Alex hi');
    assert.deepEqual(sent, ['hi', '/tell Alex hi']);
});

// A bot whose chat sends pieces as mineflayer's does, sorting out each piece the server would take as a command.
function piecingBot({ oldVersion = false } = {}) {
    const commands = [];
    const chats = [];
    const whispers = [];
    const bot = {
        supportFeature: name => oldVersion && name === 'lessCharsInChat',
        chat: message => {
            for (const piece of chatPieces(message, oldVersion ? 100 : 256)) (runsAsCommand(piece) ? commands : chats).push(piece);
        },
        whisper: (username, message) => whispers.push([username, message]),
    };
    return { bot, commands, chats, whispers };
}

test('a command on a line of its own is caught, and the whole message is dropped', () => {
    const guard = makeChatGuard(STRICT);
    const refused = ['ok\n/give @s diamond 64', 'ok\n  /op Steve', 'x'.repeat(300) + '\n\n/minecraft:kill @a'];
    for (const message of refused) assert.equal(guard(message).allowed, false, JSON.stringify(message.slice(-30)));
    assert.match(guard('ok\n/give @s diamond').reason, /would have run \/give, so none of it was sent/);
    const letThrough = ['ok\n/tell Alex hi', 'see 1/2 of the field', 'a'.repeat(254) + ' /give is a command'];
    for (const message of letThrough) assert.deepEqual(guard(message), { allowed: true, message }, JSON.stringify(message.slice(-30)));

    const { bot, commands, chats } = piecingBot();
    attach(bot, ctx => guardChat(ctx, guard, quiet));
    bot.chat('Done!\n/give @s diamond_block 64');
    bot.chat('All done.\n/tell Alex the wheat is in');
    assert.deepEqual(commands, ['/tell Alex the wheat is in']);
    assert.deepEqual(chats, ['All done.']);
});

test('a slash a cut puts at the start of a piece is made plain, and the message is sent', () => {
    const guard = makeChatGuard(STRICT);
    // The cut lands where the message's length puts it: on the slash, or on spaces in front of it.
    for (const [message, sent] of [
        ['a'.repeat(256) + '/op Steve', 'a'.repeat(256) + '∕op Steve'],
        ['a'.repeat(255) + ' /give is a command', 'a'.repeat(255) + ' ∕give is a command'],
        ['a'.repeat(256) + '  /gamemode creative', 'a'.repeat(256) + '  ∕gamemode creative'],
        ['hi\r/tp 0 300 0', 'hi /tp 0 300 0'], // a carriage return on its own splits nothing
    ]) assert.deepEqual(guard(message), { allowed: true, message: sent }, JSON.stringify(message.slice(-30)));

    const { bot, commands, chats } = piecingBot();
    attach(bot, ctx => guardChat(ctx, guard, quiet));
    bot.chat('a'.repeat(256) + '/gamemode creative');
    assert.deepEqual(commands, []);
    assert.deepEqual(chats, ['a'.repeat(256), '∕gamemode creative']);
});

test('on versions that cut chat at 100 characters, the guard cuts there too', () => {
    const { bot, commands, chats } = piecingBot({ oldVersion: true });
    attach(bot, ctx => guardChat(ctx, makeChatGuard(STRICT), quiet));
    bot.chat('a'.repeat(100) + '/tp 0 300 0');
    bot.chat('a'.repeat(98) + ' /tp is how admins move');
    assert.deepEqual(commands, []);
    assert.equal(chats.join(''), 'a'.repeat(100) + '∕tp 0 300 0' + 'a'.repeat(98) + ' /tp is how admins move');
});

test('a reply openChat made plain is sent whole when cleaning it moves the cuts', async t => {
    setSettings({ only_chat_with: [], chat_ingame: true, speak: false, language: 'en' });
    t.mock.method(serverProxy, 'getSocket', () => ({ emit() {} }));
    const { bot, commands, chats } = piecingBot();
    const warned = [];
    attach(bot, ctx => guardChat(ctx, makeChatGuard(STRICT), message => warned.push(message)));
    const agent = new Agent();
    agent.name = 'Fairy';
    agent.bot = bot;
    // The '/' of "and/or" is two past the cut; taking out the colour code '§c' brings it onto the cut.
    await agent.openChat('§c' + 'a'.repeat(252) + ' and/or more');
    assert.deepEqual(warned, []);
    assert.deepEqual(commands, []);
    assert.equal(chats.join('').trimEnd(), 'a'.repeat(252) + ' and∕or more');
});

test('what a player cannot type is taken out before it is sent', () => {
    assert.equal(cleanChat('§cred §lbold'), 'red bold');
    assert.equal(cleanChat('a § sign, §Zno code'), 'a  sign, Zno code', 'a sign that starts no code goes alone');
    assert.equal(cleanChat('one\ttwo\x07\x7f'), 'one two');
    assert.equal(cleanChat('line one\r\nline two\rline three'), 'line one\nline two line three');
    assert.equal(cleanChat('/tell Alex hi\nthere'), '/tell Alex hi there', 'a command is sent whole, on one line');
    assert.equal(cleanChat('  /tell Alex hi'), '/tell Alex hi', 'and without the spaces in front of it');

    const guard = makeChatGuard(STRICT);
    assert.equal(guard('\x00/give @s diamond').allowed, false, 'a hidden character does not hide a command');
    assert.equal(guard('§a/op Steve').allowed, false);
    assert.equal(guard('hi§r').message, 'hi');
    const open = makeChatGuard(resolvePolicy({ fair_play: 'custom', fair_play_custom: { slash_commands: true } }));
    assert.deepEqual(open('§k/tp 0 0 0'), { allowed: true, message: '/tp 0 0 0' });

    const { bot, chats, whispers } = piecingBot();
    attach(bot, ctx => guardChat(ctx, guard, quiet));
    bot.chat('§6gold\tstar');
    bot.chat(42);
    bot.whisper('Alex', '§chi\x07 there');
    assert.deepEqual(chats, ['gold star', '42']);
    assert.deepEqual(whispers, [['Alex', 'hi there']]);
});

test("the chat guard survives mineflayer injecting bot.chat after the install hook runs", () => {
    // Mirror mineflayer's order: createBot returns without bot.chat; plugins arrive on 'inject_allowed'.
    const agent = agentWithModes({});
    const bot = new EventEmitter();
    bot._client = new EventEmitter();
    bot.modes = agent.bot.modes;
    agent.bot = bot;
    agent.prompter.profile = {};
    installFairPlay(agent, { config: { fair_play: 'strict', host: 'h', port: 1 } });
    const sent = [];
    bot.chat = message => sent.push(message); // the chat plugin injecting itself
    bot.emit('inject_allowed');
    bot.chat('/skin clear');
    bot.chat('hello');
    assert.deepEqual(sent, ['hello']);
    bot.emit('end');
});

test('becoming an operator or leaving survival is noticed, and cleared when fixed', () => {
    const bot = new EventEmitter();
    bot._client = new EventEmitter();
    bot.entity = { id: 5 };
    bot.game = { gameMode: 'survival' };
    const events = [];
    const watch = watchPermissions(bot, { onViolation: r => events.push(['bad', r]), onClear: () => events.push(['ok']) });
    bot._client.emit('entity_status', { entityId: 99, entityStatus: 28 }); // someone else's status
    assert.equal(watch.violation, null);
    bot._client.emit('entity_status', { entityId: 5, entityStatus: 26 }); // the bot is now op level 2
    assert.match(watch.violation, /operator \(level 2\)/);
    bot.game.gameMode = 'creative';
    bot.emit('game');
    assert.match(watch.violation, /creative/);
    bot._client.emit('entity_status', { entityId: 5, entityStatus: 24 });
    bot.game.gameMode = 'survival';
    bot.emit('game');
    assert.equal(watch.violation, null);
    assert.deepEqual(events.map(e => e[0]), ['bad', 'bad', 'bad', 'ok']);
    // Stopped, it watches nothing more, and leaves no listener behind.
    watch.stop();
    assert.deepEqual([bot.listenerCount('game'), bot._client.listenerCount('entity_status')], [0, 0]);
});

// Strict, but seeing all around: the scenes put things on every side of the bot.
const ALL_AROUND = { fair_play: 'custom', fair_play_custom: { fov_degrees: 360 } };
function fairAgent(build, config = { ...ALL_AROUND, host: 'localhost', port: 1 }, prepare = () => {}) {
    const { w, bot, agent, ran } = fairAgentParts(build, prepare);
    const handle = fairPlayAsAtStart(agent, { config, perceptionOptions: { getStateId: w.getStateId, ...NO_BUDGETS } });
    return { agent, bot, handle, ran };
}

/** The world, bot and agent `fairAgent` sets fair play up on, with nothing set up yet. */
function fairAgentParts(build, prepare = () => {}) {
    const w = fixtureWorld({ min: [-16, -4, -16], max: [16, 16, 16] });
    w.fill('stone', [-16, 0, -16], [16, 0, 16]);
    build(w);
    const bot = stubBot(w);
    bot._client = new EventEmitter();
    bot.game = { gameMode: 'survival', dimension: 'overworld' };
    bot.worldIdentity = 'w1';
    bot.chat = () => {};
    prepare(bot);
    const ran = [];
    const agent = {
        name: 'Fairy', bot, task: null, openChat: () => {},
        prompter: { profile: {}, getInitModes: () => ({}) },
        // Stands in for CE's action runner: records the label; a label starting "search:" comes back empty-handed.
        actions: actionsOver(() => agent, async label => {
            ran.push(label);
            return label.startsWith('search:') ? { success: false, text: 'Could not find any sand in 64 blocks.', message: 'Could not find any sand in 64 blocks.' }
                : { success: true, message: 'done' };
        }),
    };
    initModes(agent);
    return { w, bot, agent, ran };
}

test('installing with fair_play off changes nothing', () => {
    const agent = agentWithModes({});
    agent.bot.on = () => {};
    assert.equal(installFairPlay(agent, { config: {} }), null);
    assert.equal(agent.fairPlay, undefined);
});

test('installing fair play on a spawned bot makes world.js fair', () => {
    const { agent, bot, handle } = fairAgent(w => {
        w.fill('stone', [4, 1, -2], [8, 5, 2]);
        w.set('diamond_ore', 6, 3, 0); // buried
        w.set('diamond_ore', -6, 1, 0); // in the open
    });
    assert.ok(handle.perception);
    assert.equal(agent.worldMemory ?? null, null, 'world memory is off unless the setting says so');
    assert.equal(agent.fairPlay, handle);
    assert.equal(handle.scope, 'world:w1/overworld');
    const found = world.getNearestBlocksWhere(bot, b => b.name === 'diamond_ore', 32, 5);
    assert.deepEqual(found.map(b => b.position.x), [-6]);
    assert.equal(worldQueries(bot).findBlocks, fairQueries.findBlocks, 'its world queries are the fair ones');
    assert.notEqual(worldQueries({}).findBlocks, fairQueries.findBlocks,
        'and a bot fair play was not installed on keeps the raw ones');
    bot.emit('end');
});

test('fair play alone on a bot already in the world wires itself in, and is refused after world memory set up alone', () => {
    const plain = { ...ALL_AROUND, host: 'localhost', port: 1 };
    // Alone, with memory off: it makes its own perception at once, and world.js is fair.
    const bare = fairAgentParts(() => {});
    const handle = installFairPlay(bare.agent, { config: plain, perceptionOptions: { getStateId: bare.w.getStateId, ...NO_BUDGETS } });
    assert.ok(handle.perception, 'its own perception');
    assert.equal(worldQueries(bare.bot).findBlocks, fairQueries.findBlocks);
    bare.bot.emit('end');

    // World memory set up first, alone, opens the world with no rules of sight in force: it would record what the
    // bot can't see, so fair play set up after it says so instead of running unwired.
    const late = fairAgentParts(() => {});
    const withMemory = { ...plain, world_memory: true };
    assert.ok(installWorldMemory(late.agent, { config: withMemory, memoryDir: tempDir('fair-after-memory-'), perceptionOptions: NO_BUDGETS }));
    assert.throws(() => installFairPlay(late.agent, { config: withMemory, perceptionOptions: NO_BUDGETS }),
        /world memory opened this world before fair play's rules of sight were in force: set the two up together/);
    late.bot.emit('end');
});

test('!entities lists what the bot heard but cannot see, without coordinates', () => {
    const { agent, bot, handle } = fairAgent(w => w.fill('stone', [4, 1, -3], [4, 6, 3])); // a wall to the east
    const zombie = { id: 7, type: 'hostile', name: 'zombie', position: new Vec3(8.5, 1, 0.5), height: 1.95 };
    const cow = { id: 8, type: 'animal', name: 'cow', position: new Vec3(-6.5, 1, 0.5), height: 1.4 };
    bot.entities[7] = zombie; bot.entities[8] = cow;
    handle.perception.hearSound('entity.zombie.ambient', zombie.position); // behind the wall
    handle.perception.hearSound('entity.cow.ambient', cow.position);       // in plain view
    assert.deepEqual(handle.heardLines(), ['heard: zombie (east, close)']);
    const report = getCommand('!entities').perform(agent);
    assert.match(report, /entities: 1 cow\(s\)/);
    assert.match(report, /heard: zombie \(east, close\)/);
    assert.doesNotMatch(report, /heard: cow/, 'something in view is not also reported as heard');
    assert.doesNotMatch(report, /8\.5/, 'no coordinates');
    bot.emit('end');
});

test('end to end: once installed, a skill cannot open a chest it cannot see, but the pathfinder is left alone', async () => {
    const opened = [];
    const { bot } = fairAgent(w => {
        w.fill('stone', [2, 1, -2], [2, 4, 2]); // a wall
        w.set('chest', 3, 1, 0);                // a chest behind it, within reach
    }, undefined, b => { b.openContainer = async block => { opened.push(block.name); return 'window'; }; });
    const chest = bot.blockAt(new Vec3(3, 1, 0));
    // Skills, commands and generated code run inside one of CE's actions; that is what the guard looks for.
    const action = { bot, signal: new AbortController().signal, cleanups: new Set() };
    await assert.rejects(withAction(action, () => bot.openContainer(chest)), /can't see the block at 3, 1, 0/);
    assert.deepEqual(opened, []);
    assert.equal(await bot.openContainer(chest), 'window', 'a call from outside any action passes through');
    bot.emit('end');
});

test('with world memory off the bot knows what is in view, nothing beyond it, and has no memory !recall', () => {
    const { agent, bot, handle } = fairAgent(w => {
        w.set('chest', 6, 1, 0);
        w.fill('stone', [6, 1, 3], [6, 5, 8]); // a wall to hide behind, south of the chest
    });
    const chest = new Vec3(6, 1, 0);
    assert.equal(handle.perception.blockAt(chest)?.name, 'chest', 'in view');
    bot.moveTo(6.5, 1, 10.5); // behind the wall
    assert.equal(handle.perception.blockAt(chest), null, 'out of view, it is not remembered');
    assert.notEqual(getCommand('!recall', agent), recallCommand, 'nothing to recall, so no memory command for it');
    bot.emit('end');
});

test('an empty-handed search is explained once: not found means not seen', async () => {
    const { agent, bot } = fairAgent(() => {});
    const found = await agent.actions.runAction('action:collectBlocks', async () => {});
    assert.equal(readByModel(agent, found.message), 'done', 'ordinary results are left alone');
    const empty = await agent.actions.runAction('search:sand', async () => {});
    assert.equal(empty.message, 'Could not find any sand in 64 blocks.', 'the action\'s own result is its own words');
    assert.equal(readByModel(agent, empty.message), 'Could not find any sand in 64 blocks.' + SEARCH_HINT_NO_MEMORY,
        'the sentence is added where the model reads it, and offers no memory when world memory is off');
    assert.equal(readByModel(agent, empty).text, 'Could not find any sand in 64 blocks.' + SEARCH_HINT_NO_MEMORY, 'a tool\'s result gets it too');
    const remembers = { remembers: true };
    assert.deepEqual(withSearchHint({ status: 'failed', text: 'Could not find any sand in 64 blocks.', message: 'Could not find any sand in 64 blocks.' }, remembers).message,
        'Could not find any sand in 64 blocks.' + SEARCH_HINT);
    assert.equal(withSearchHint({ text: 'There is no furnace nearby and you have no furnace.' }, remembers).text.endsWith(SEARCH_HINT), true);
    assert.equal(withSearchHint({ text: 'Collected 3 oak_log.' }).text, 'Collected 3 oak_log.');
    // Not a search of the world: what a chest holds, room beside the bot, a block it just placed.
    for (const text of ['Could not find any iron_ingot in the chest.', 'Could not find a free space to place a furnace for iron_ingot.',
        'Could not find the crafting table placed for stick.', 'Could not find the far shore within range. Face the water and try again.'])
        assert.equal(withSearchHint({ text }).text, text, text);
    assert.equal(withSearchHint({ text: 'Opened the chest.\nCould not find any iron_ingot in the chest.\nCould not find a door to use.' }, remembers).text.endsWith(SEARCH_HINT), true,
        'a search among the lines still gets it');
    assert.equal(withSearchHint({ text: 'Could not find a door to use.\nOn the way you noticed: the chest at 3, 1, 3 is gone.' }, remembers).text,
        'Could not find a door to use.' + SEARCH_HINT + '\nOn the way you noticed: the chest at 3, 1, 3 is gone.',
        'the sentence follows the search, and what comes after it keeps its own line');
    const once = withSearchHint(withSearchHint({ text: 'Could not find a chest nearby.' }, remembers), remembers);
    assert.equal(once.text.split(SEARCH_HINT).length, 2, 'the sentence is not added twice');
    assert.equal(withSearchHint({ text: 'Could not find a chest nearby.' }).text, 'Could not find a chest nearby.' + SEARCH_HINT_NO_MEMORY,
        'without being told memory is on, the sentence offers none');
    bot.emit('end');
});

test('installed, a single hit walks within a survival player\'s reach first, not the stock five blocks', () => {
    const { bot } = fairAgent(() => {});
    const mob = x => ({ id: 9, name: 'pig', position: new Vec3(x, 1, 0.5), width: 0.9, height: 0.9 });
    assert.equal(withinAttackReach(bot, mob(3.4)), true, 'eye to hitbox within 3');
    assert.equal(withinAttackReach(bot, mob(4.5)), false, 'four blocks off: walk closer first');
    bot.emit('end');
});

test('installed, digDown digs a staircase, unless the rules of sight see all round', () => {
    const { bot } = fairAgent(() => {});
    assert.equal(ask(bot, DIG_DOWN_STAIRS), true);
    bot.emit('end');
    const seeing = fairAgent(() => {}, { fair_play: 'custom', fair_play_custom: { sight: 'all' }, host: 'localhost', port: 1 });
    assert.equal(ask(seeing.bot, DIG_DOWN_STAIRS), false, 'a bot that sees all round can read what is under the floor');
    seeing.bot.emit('end');
    assert.equal(ask({}, DIG_DOWN_STAIRS), false, 'with no fair play, the shaft');
});

test('installed, the keys keep a walk to its way while the head turns, and say so where the head turns at once instead', () => {
    const answers = custom => {
        const { bot } = fairAgent(() => {}, { fair_play: 'custom', fair_play_custom: custom, host: 'localhost', port: 1 });
        const steered = ask(bot, KEY_WALK)(1);
        ask(bot, KEY_WALK)(null);
        bot.emit('end');
        return steered;
    };
    assert.deepEqual([answers({}), answers({ turn_speed: 'instant' })], [true, false]);
});

test('a new dimension gets its own perception on respawn', () => {
    const { bot, handle } = fairAgent(() => {});
    const first = handle.perception;
    bot.game.dimension = 'the_nether';
    bot.emit('spawn');
    assert.notEqual(handle.perception, first);
    assert.equal(handle.scope, 'world:w1/the_nether');
    bot.emit('end');
});

test('what fair play wires in at a spawn is undone by the kernel: once at a respawn, and all of it when fair play is taken off', () => {
    const { agent, bot, handle } = fairAgent(() => {});
    const ticks = () => bot.listenerCount('physicsTick');
    const watching = ticks();
    const heard = [];
    handle.onHeard(sound => heard.push(sound));
    bot.emit('spawn'); // a respawn in the same world
    assert.equal(ticks(), watching, 'the look watch is there once');
    handle.perception.hearSound('entity.zombie.ambient', new Vec3(3, 1, 0));
    assert.equal(heard.length, 1, 'a sound is passed on once');
    const perception = handle.perception;
    kernelOf(agent).remove('fair_play');
    assert.equal(fairPlayOf(bot), null, 'the queries are no longer fair play\'s');
    assert.equal(ticks(), 0, 'nothing of fair play\'s, the look watch included, still watches the ticks');
    assert.equal(agent.fairPlay, undefined);
    perception.hearSound?.('entity.zombie.ambient', new Vec3(3, 1, 0));
    assert.equal(heard.length, 1, 'nothing is heard through it');
    bot.emit('end');
});

test('while the bot is an operator, every action is refused with a reason', async () => {
    const { bot, agent, ran } = fairAgent(() => {});
    bot._client.emit('entity_status', { entityId: bot.entity.id, entityStatus: 28 });
    const result = await agent.actions.runAction('action:collectBlocks', async () => {});
    assert.equal(result.status, 'blocked');
    assert.match(result.message, /operator/);
    assert.deepEqual(ran, []);
    bot._client.emit('entity_status', { entityId: bot.entity.id, entityStatus: 24 });
    await agent.actions.runAction('action:collectBlocks', async () => {});
    assert.deepEqual(ran, ['action:collectBlocks']);
    bot.emit('end');
});

test("strict refuses CE's task harness, which needs an operator bot", async () => {
    const { agent, bot } = fairAgent(() => {}, { fair_play: 'strict', host: 'h', port: 1, task: { type: 'cooking' } });
    const result = await agent.actions.runAction('action:anything', async () => {});
    assert.match(result.message, /task harness/);
    bot.emit('end');
});
