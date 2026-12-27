// SPDX-License-Identifier: CC0-1.0
// Live checks of bots that talk to each other: the MindServer, four agents each in a process of its own, and a real
// server, with recorded replies (no model calls, free to run).
//   node tests/live/conversation_scenarios.js [--edition=java|bedrock] [--port=55918] [--mind-port=8083]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker (stage.js). --port and --mind-port are the Java server's port and the MindServer's, to run
// beside other test servers.
//
//   1. Two pairs of bots talk at the same time, one asking the other something and then ending it: a bot on native
//      tools with another, and a bot on text commands with one that has a Brain. Each partner finds the end in its
//      history, and in the 45 seconds after it, well past the 30 a bot waits before it asks after an answer, no
//      model is asked anything.
//   2. The first of them mines stone. A person who changes the plan is heard after the block under way, and what is asked now is
//      done. Its partner, who asks something in the middle of the next lot, is heard once all of it is mined.
//   3. A bot's partner leaves the game in the middle of a conversation: the bot is told once, and asks no more.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { startAgents } from '../helpers/whole_agent.js';
import { tempDir } from '../helpers/temp_dir.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const G = GROUND_Y;
const [ASKER, PARTNER, TEXT_ASKER, BRAIN_PARTNER] = ['CEAsker', 'CEPartner', 'CETextAsker', 'CEBrain'];
const QUESTION = 'How much iron do you have?', ANSWER = 'I have ten iron ingots.';
const QUIET_MS = 45000;
const LONG_LOT = 40, SHORT_LOT = 8;

const results = [];
/** One scene. Each builds on the one before, so the first that fails ends the run. */
const scenario = async (name, fn) => {
    const started = Date.now();
    try {
        const details = await fn();
        const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
        results.push(result);
        console.log(JSON.stringify(result));
    } catch (error) {
        const result = { name, status: 'failed', durationMs: Date.now() - started, error: error.message };
        results.push(result);
        console.log(JSON.stringify(result));
        throw error;
    }
};

// What each bot's model answers, in turn. A partner takes a while over it, as a model does, so that the asker
// has finished its own turn by then. A text model's replies are the role "summary" of the replay provider.
const call = (name, args = {}) => ({ id: `${name}-${Math.random().toString(16).slice(2)}`, name, arguments: args });
const RECORDED = {
    [ASKER]: [
        { role: 'task', calls: [call('startConversation', { player_name: PARTNER, message: QUESTION })] },
        { role: 'task', text: 'I asked.' },
        { role: 'task', text: 'Thanks, bye!', calls: [call('endConversation', { player_name: PARTNER })] },
        { role: 'task', text: 'Ten ingots, it says.' },
        { role: 'task', calls: [call('collectBlocks', { type: 'stone', num: LONG_LOT })] },
        { role: 'task', text: 'Sticks it is.', calls: [call('craftRecipe', { recipe_name: 'stick', num: 1 })] },
        { role: 'task', text: 'I have four sticks.' },
        { role: 'task', calls: [call('collectBlocks', { type: 'stone', num: SHORT_LOT })] },
        { role: 'summary', text: 'respond' }, // whether to answer its partner, which talks to it while it mines
        { role: 'task', text: 'All mined, bye!', calls: [call('endConversation', { player_name: PARTNER })] },
        { role: 'task', text: 'The stone is here.' },
        { role: 'task', calls: [call('startConversation', { player_name: PARTNER, message: 'And how much gold?' })] },
        { role: 'task', text: 'I asked again.' },
        { role: 'task', text: 'It has left.' },
    ],
    [PARTNER]: [{ role: 'task', delay_ms: 4000, text: ANSWER },
        { role: 'task', calls: [call('startConversation', { player_name: ASKER, message: 'Is the stone mined?' })] }, { role: 'task', text: 'I asked how it goes.' },
        { role: 'task', delay_ms: 60000, text: 'No gold.' }],
    [TEXT_ASKER]: [
        { role: 'summary', text: `!startConversation("${BRAIN_PARTNER}", "${QUESTION}")` },
        { role: 'summary', text: `Thanks, bye! !endConversation("${BRAIN_PARTNER}")` },
        { role: 'summary', text: 'Ten ingots, it says.' },
    ],
    [BRAIN_PARTNER]: [{ role: 'brain', delay_ms: 4000, calls: [call('say', { message: ANSWER })] }],
};
const KIND = {
    [ASKER]: { use_function_calling: true, use_brain_agent: false }, [PARTNER]: { use_function_calling: true, use_brain_agent: false },
    [TEXT_ASKER]: { use_function_calling: false, use_brain_agent: false }, [BRAIN_PARTNER]: { use_function_calling: true, use_brain_agent: true, use_rp_agent: false },
};

const stage = await openStage({ port: Number(arg('port') || 55918) });
const dir = tempDir('conversation-live-');
let agents = [], failed = false;
try {
    const cmd = stage.cmd;
    await stage.keepLoaded(-16, -16, 16, 16);
    await cmd(`fill -12 ${G} -12 12 ${G + 7} 12 air`);
    await cmd(`fill -12 ${G - 1} -12 12 ${G - 1} 12 stone`);
    await cmd(`setworldspawn 0 ${G} 0`);
    stage.fillsFit();
    await stage.noSpawning();
    await stage.clearEntities();

    const profiles = Object.entries(RECORDED).map(([name, replies]) => {
        const transcript = path.join(dir, `replies-${name}.json`);
        writeFileSync(transcript, JSON.stringify(replies));
        rmSync(`bots/${name}`, { recursive: true, force: true }); // this script's own bots: nothing kept from its last run
        return { name, model: { api: 'replay', model: transcript }, embedding: false, cooldown: 0, tool_narration: 'none', ...KIND[name],
            modes: { torch_placing: false, item_collecting: false, hunting: false, elbow_room: false, idle_staring: false } };
    });
    agents = await startAgents({ profiles, dir, spawnMs: 180000, settings: {
        ...stage.settings, ...fairPlaySettings(), mindserver_port: Number(arg('mind-port') || 8083), init_message: '',
        num_examples: 0, max_messages: 200, load_memory: false, allow_insecure_coding: false,
    } });
    await stage.letGo();
    const [asker, partner, textAsker, brainPartner] = agents;
    const calls = agent => agent.state?.agentSystem.usage.calls ?? 0;
    const chatting = agent => agent.state?.action.kind === 'chatting';
    const remembers = agent => {
        try { return JSON.parse(readFileSync(`bots/${agent.name}/memory.json`, 'utf8')).turns.map(turn => turn.content); } catch { return []; }
    };
    const log = () => asker.log.slice(-3000);
    await waitFor(() => agents.every(agent => agent.state), 30000, log);

    await scenario('a conversation that one bot ends is over for both, and asks no model anything more', async () => {
        asker.tell('ADMIN', `Ask ${PARTNER} how much iron it has.`);
        textAsker.tell('ADMIN', `Ask ${BRAIN_PARTNER} how much iron it has.`);
        for (const [one, other] of [[asker, partner], [textAsker, brainPartner]]) {
            await waitFor(() => remembers(other).some(turn => turn.includes(`Conversation with ${one.name} ended with message`) || turn.includes(`${one.name} ended the conversation`)),
                60000, () => `${other.name} never learned that it was over: ${JSON.stringify(remembers(other))}\n${log()}`);
            await waitFor(() => one.heard.includes('Ten ingots, it says.'), 20000, log);
            assert.ok(remembers(one).some(turn => turn.includes(ANSWER)), `${one.name} was answered before it ended the conversation`);
        }
        await delay(3000); // the states that carry the last calls
        assert.deepEqual(agents.map(calls), [4, 1, 3, 1], 'each model was asked what the conversation took');
        assert.deepEqual(agents.filter(chatting).map(agent => agent.name), [], 'nobody is in a conversation');
        await delay(QUIET_MS);
        assert.deepEqual(agents.map(calls), [4, 1, 3, 1], 'no model is asked once the conversations are over');
        assert.ok(!asker.log.includes("hasn't responded"), 'nobody waits for an answer');
    });

    await scenario('a long dig ends early for a person who speaks, and not for a bot', async () => {
        const before = calls(asker);
        const has = name => asker.state?.inventory.counts[name] ?? 0;
        const said = words => waitFor(() => asker.heard.includes(words), 90000, () => `it never said "${words}", with ${has('cobblestone')} stone\n${log()}`);
        const dug = () => remembers(asker).filter(turn => turn.startsWith('collectBlocks: '));
        await cmd(`give ${ASKER} iron_pickaxe`);
        await cmd(`give ${ASKER} oak_planks 4`);
        await waitFor(() => has('oak_planks') === 4, 15000, () => 'it has no planks');

        asker.tell('ADMIN', `Mine ${LONG_LOT} stone.`);
        await waitFor(() => has('cobblestone') >= 2, 60000, log);
        asker.tell('ADMIN', 'Forget the stone, make me sticks.');
        await said('I have four sticks.');
        await waitFor(() => has('stick') === 4, 5000, () => `it has ${has('stick')} sticks`);
        const mined = has('cobblestone');
        await waitFor(() => dug().length === 1, 5000, () => 'the first lot is not in its history');
        const [, broken] = dug()[0].match(/^collectBlocks: \[partial: spoken_to\] Broke (\d+)\/40 stone; .*Stopped there because someone spoke to you/) ?? assert.fail(dug()[0]);
        assert.ok(broken < LONG_LOT / 2, `it mined ${broken} before it listened`);

        asker.tell('ADMIN', `Now mine ${SHORT_LOT} more.`);
        await waitFor(() => has('cobblestone') > mined, 60000, log);
        partner.tell('ADMIN', `Ask ${ASKER} how it goes.`);
        await said('The stone is here.');
        await waitFor(() => dug().length === 2, 5000, () => 'the second lot is not in its history');
        assert.match(dug()[1], /^collectBlocks: Broke 8\/8 stone/);
        const turns = remembers(asker), asked = turns.findIndex(turn => turn.includes('Is the stone mined?'));
        assert.ok(asked >= 0 && asked < turns.indexOf(dug()[1]), 'its partner spoke while it mined');
        await waitFor(() => !chatting(asker), 5000, () => 'it is still in a conversation');
        await waitFor(() => calls(asker) === before + 7, 5000, () => `its model was asked ${calls(asker) - before} times, not 7`);
        return { broken: Number(broken) };
    });

    await scenario('a bot whose partner leaves the game is told once', async () => {
        const before = calls(asker);
        asker.tell('ADMIN', 'Ask how much gold it has too.');
        await waitFor(() => asker.heard.includes('I asked again.') && calls(partner) >= 1, 30000, log);
        await delay(1000);
        partner.leave();
        await waitFor(() => asker.heard.includes('It has left.'), 40000, log);
        await delay(3000);
        assert.equal(chatting(asker), false, 'the conversation is over');
        assert.equal(calls(asker), before + 3);
        assert.ok(remembers(asker).some(turn => turn.includes(`${PARTNER} disconnected`)));
        await delay(QUIET_MS);
        assert.equal(calls(asker), before + 3, 'it does not go on asking after the one that left');
    });
} catch (error) {
    failed = true;
    console.error(error);
} finally {
    console.log(JSON.stringify({ status: failed ? 'failed' : 'passed', results, messages: Object.fromEntries(agents.map(agent => [agent.name, agent.heard])) }));
    await agents[0]?.stop();
    await stage.stop();
    process.exit(failed ? 1 : 0);
}
