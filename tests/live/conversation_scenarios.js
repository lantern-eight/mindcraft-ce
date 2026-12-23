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
//   2. A bot's partner leaves the game in the middle of a conversation: the bot is told once, and asks no more.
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

const results = [];
/** One scene. The second builds on the first, so the first that fails ends the run. */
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
        { role: 'task', calls: [call('startConversation', { player_name: PARTNER, message: 'And how much gold?' })] },
        { role: 'task', text: 'I asked again.' },
        { role: 'task', text: 'It has left.' },
    ],
    [PARTNER]: [{ role: 'task', delay_ms: 4000, text: ANSWER }, { role: 'task', delay_ms: 60000, text: 'No gold.' }],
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

    await scenario('a bot whose partner leaves the game is told once', async () => {
        asker.tell('ADMIN', 'Ask how much gold it has too.');
        await waitFor(() => asker.heard.includes('I asked again.') && calls(partner) >= 1, 30000, log);
        await delay(1000);
        partner.leave();
        await waitFor(() => asker.heard.includes('It has left.'), 40000, log);
        await delay(3000);
        assert.equal(chatting(asker), false, 'the conversation is over');
        assert.equal(calls(asker), 7);
        assert.ok(remembers(asker).some(turn => turn.includes(`${PARTNER} disconnected`)));
        await delay(QUIET_MS);
        assert.equal(calls(asker), 7, 'it does not go on asking after the one that left');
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
