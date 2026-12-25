// SPDX-License-Identifier: CC0-1.0
// An agent's version and port follow its edition while nobody has set them, on every way an agent is made or
// changed: from settings.js, in the page's new-agent form, in an agent's settings, and from a saved session. The
// MindServer keeps them as they were set, and hands the bot what they come to.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import test, { after } from 'node:test';
import mc from 'minecraft-protocol';
import { io } from 'socket.io-client';
import rootSettings from '../settings.js';
import { DEFAULT_BEDROCK_PORT, EDITION_SERVER } from '../src/agent/bedrock/connect.js';
import { enteredIn, settingsAfterChange, specFor, workedOut, worldFor } from '../src/mindcraft/edition_settings.js';
import { closeMindServer, getAgentSettings, getServer as getMindServer, registerAgent, serverIsUnknown } from '../src/mindcraft/mindserver.js';
import { createAgent, destroyAgent, getAgentProcess, init } from '../src/mindcraft/mindcraft.js';
import { AgentProcess } from '../src/process/agent_process.js';
import { pageText, pageFunctions } from './helpers/page_script.js';

const JAVA = EDITION_SERVER.java;
const BEDROCK = { minecraft_version: 'auto', port: DEFAULT_BEDROCK_PORT };
const html = pageText('index.html');
const file_spec = JSON.parse(pageText('settings_spec.json'));
const server_of = ({ minecraft_version, port }) => ({ minecraft_version, port });

// a MindServer of its own that a page may ask without a token, whose agents start no process
delete process.env.MINDCRAFT_CONTROL_TOKEN;
delete process.env.MINDCRAFT_BIND_HOST;
for (const method of ['log', 'warn', 'error']) console[method] = () => {};
AgentProcess.prototype.start = function () { this.has_started = true; };
await init(false, 0, false);
const url = `http://127.0.0.1:${getMindServer().address().port}`;
const page = io(url, { transports: ['websocket'], reconnection: false });
await once(page, 'connect');
const ask = (...args) => page.timeout(20000).emitWithAck(...args);
const made = new Set();
after(async () => {
    for (const name of made) destroyAgent(name);
    page.close();
    await closeMindServer();
});

/** An agent that is there, stopped, with these settings. */
async function stopped(name, settings) {
    made.add(name);
    const result = await createAgent({ host: '127.0.0.1', ...settings, profile: { name, model: 'a' } }, { start: false });
    assert.equal(result.success, true, result.error);
}

test('an automatic restart looks for the server when settings that waited for it named another, and only then', async () => {
    await stopped('put_off', { minecraft_edition: 'bedrock', minecraft_version: null, port: null });
    const { beforeRestart } = getAgentProcess('put_off');
    assert.equal(serverIsUnknown('put_off'), true);
    await beforeRestart();
    assert.equal(serverIsUnknown('put_off'), false);
    assert.equal(beforeRestart(), null);
});

test('an agent keeps a version and port left to the edition as such, and its bot gets that edition\'s', async () => {
    for (const [minecraft_edition, expected] of [['java', JAVA], ['bedrock', BEDROCK]]) {
        const name = `follows_${minecraft_edition}`;
        await stopped(name, { minecraft_edition, minecraft_version: null, port: null });
        assert.deepEqual(server_of(getAgentSettings(name)), { minecraft_version: null, port: null });
        const { settings, entered } = await ask('get-settings', name);
        assert.deepEqual(server_of(settings), server_of(expected), 'what the bot connects with');
        assert.deepEqual(entered, { minecraft_edition, minecraft_version: null, port: null }, 'what a form starts from');
    }
});

test('the port emptied in an agent\'s settings is its edition\'s again, for one that is connected too', { timeout: 60000 }, async () => {
    await stopped('emptied', { minecraft_edition: 'java', minecraft_version: '1.21.11', port: 25570 });
    const settings = { host: '127.0.0.1', minecraft_edition: 'java', minecraft_version: '1.21.11', profile: { name: 'emptied', model: 'a' } };
    for (const port of [null, undefined, '']) {
        assert.equal((await ask('set-agent-settings', 'emptied', { ...settings, port }, { start: false })).success, true);
        const now = (await ask('get-settings', 'emptied')).settings;
        assert.deepEqual(server_of(now), { minecraft_version: '1.21.11', port: JAVA.port });
    }
    // connected: its process is told to restart once the new server has been looked for, and reads it then
    const agent = io(url, { transports: ['websocket'], reconnection: false, auth: { agentToken: getAgentProcess('emptied').process_token } });
    await once(agent, 'connect');
    agent.emit('connect-agent-process', 'emptied');
    await agent.timeout(20000).emitWithAck('get-settings', 'emptied'); // answered once the MindServer has it as connected
    const restart = once(agent, 'restart-agent').then(() => agent.timeout(20000).emitWithAck('get-settings', 'emptied'));
    assert.equal((await ask('set-agent-settings', 'emptied', { ...settings, minecraft_edition: 'bedrock', port: null }, {})).success, true);
    assert.deepEqual(server_of((await restart).settings), BEDROCK);
    agent.close();
});

test('changing the edition alone switches an agent, whichever way its version and port came to be', async () => {
    const change = (before, edition) => server_of(settingsAfterChange(before, { ...before, minecraft_edition: edition }));
    const open = { minecraft_version: null, port: null };
    const java = values => ({ minecraft_edition: 'java', ...values }), bedrock = values => ({ minecraft_edition: 'bedrock', ...values });
    assert.deepEqual(change(java(open), 'bedrock'), open);
    // settings saved with the old edition's own values in them, by this release's defaults or an earlier one's
    for (const minecraft_version of [JAVA.minecraft_version, '26.3', '1.21.11'])
        assert.deepEqual(change(java({ minecraft_version, port: 55916 }), 'bedrock'), open, minecraft_version);
    assert.deepEqual(change(bedrock({ minecraft_version: '1.26.70', port: 19132 }), 'java'), open);
    assert.deepEqual(change({ minecraft_version: '26.3', port: 55916 }, 'bedrock'), open, 'an agent from before there was an edition');
    // a port of one's own, and "auto", are no edition's
    assert.deepEqual(change(java({ minecraft_version: 'auto', port: 25570 }), 'bedrock'), { minecraft_version: 'auto', port: 25570 });
    // a version that only the new edition has was meant for it
    assert.deepEqual(change(java({ minecraft_version: '1.26.70', port: 19140 }), 'bedrock'), { minecraft_version: '1.26.70', port: 19140 });
    // what is set along with the edition stands, and so does everything while the edition stays
    const was = java({ minecraft_version: '26.3', port: 55916 });
    assert.deepEqual(server_of(settingsAfterChange(was, bedrock({ minecraft_version: '1.26.70', port: 19140 }))), { minecraft_version: '1.26.70', port: 19140 });
    assert.deepEqual(server_of(settingsAfterChange(was, { ...was })), { minecraft_version: '26.3', port: 55916 });
    // a client that sends back what the bot connects with, not what was set
    const shown = workedOut(java(open));
    assert.deepEqual(server_of(settingsAfterChange(java(open), { ...shown, minecraft_edition: 'bedrock' }, shown)), open);

    // and through the MindServer, for an agent of an earlier session
    await stopped('switches', java({ minecraft_version: '26.3', port: 55916 }));
    const { settings } = await ask('get-settings', 'switches');
    assert.equal((await ask('set-agent-settings', 'switches', { ...settings, minecraft_edition: 'bedrock' }, { start: true })).success, true);
    assert.deepEqual(server_of((await ask('get-settings', 'switches')).settings), BEDROCK);
    assert.equal(getAgentProcess('switches').has_started, true);
});

test('settings no bot could start with are turned down with the reason, and the agent keeps its own', async () => {
    await stopped('keeps', { minecraft_edition: 'java', minecraft_version: null, port: null });
    const answer = await ask('set-agent-settings', 'keeps',
        { host: '127.0.0.1', minecraft_edition: 'bedrock', minecraft_version: '26.3', port: null, profile: { name: 'keeps' } }, { start: true });
    assert.equal(answer.success, false);
    assert.match(answer.error, /"26\.3", which is not a Bedrock Edition version/);
    assert.equal(getAgentSettings('keeps').minecraft_edition, 'java');
});

test('what was found for "auto" is the bot\'s, and the setting stays "auto"', { timeout: 60000 }, async t => {
    const server = mc.createServer({ host: '127.0.0.1', port: 0, version: '1.21.11', 'online-mode': false });
    await once(server, 'listening');
    t.after(() => {
        for (const client of Object.values(server.clients)) { client.socket.destroy(); clearTimeout(client.closeTimer); }
        server.close();
    });
    const { port } = server.socketServer.address();
    await stopped('finds', { minecraft_edition: 'java', minecraft_version: 'auto', port });
    let answer;
    // a very busy machine can miss the ping's one second; the next start looks again
    for (let i = 0; i < 20 && answer?.settings.minecraft_version !== '1.21.11'; i++) {
        assert.equal((await ask('start-agent', 'finds')).success, true);
        answer = await ask('get-settings', 'finds');
    }
    assert.equal(answer.settings.minecraft_version, '1.21.11');
    assert.equal(answer.entered.minecraft_version, 'auto');
});

test('a new agent plays the edition settings.js names, on the page and through the API', async t => {
    const edition = rootSettings.minecraft_edition;
    t.after(() => { rootSettings.minecraft_edition = edition; });
    for (const minecraft_edition of ['bedrock', 'java']) {
        rootSettings.minecraft_edition = minecraft_edition;
        const spec = await (await fetch(`${url}/settings_spec.json`)).json();
        assert.equal(spec.minecraft_edition.default, minecraft_edition);
        assert.deepEqual(spec.port.follows_edition, { java: JAVA.port, bedrock: DEFAULT_BEDROCK_PORT });
        assert.deepEqual(Object.keys(spec), Object.keys(file_spec), 'the rest is the file\'s');
        const name = `api_${minecraft_edition}`;
        made.add(name);
        assert.equal((await ask('create-agent', { profile: { name }, host: '127.0.0.1' })).success, true);
        assert.equal(getAgentSettings(name).minecraft_edition, minecraft_edition);
        assert.equal((await ask('get-settings', name)).settings.port, EDITION_SERVER[minecraft_edition].port);
    }
});

test('a session\'s world is put on the agents of its edition: the other keeps its own version and port', () => {
    const world = { host: 'a.example', port: 25570, minecraft_version: '26.4', auth: 'offline' };
    const java = { minecraft_edition: 'java' }, bedrock = { minecraft_edition: 'bedrock', port: 19140 };
    assert.deepEqual(worldFor(world, java, java), world);
    assert.deepEqual(worldFor(world, bedrock, java), { host: 'a.example', auth: 'offline' });
});

// ---- the page's forms, on stand-ins for their fields ----

/** The fields of a form as buildForm fills them from these settings, with the functions that read and link them. */
function form(settings, root = { minecraft_edition: 'java' }) {
    const spec = JSON.parse(JSON.stringify(specFor(file_spec, root)));
    const field = () => ({ value: '', placeholder: '', listeners: [], addEventListener(_event, heard) { this.listeners.push(heard); } });
    const fields = { 'f-minecraft_edition': field(), 'f-minecraft_version': field(), 'f-port': field(), 'f-host': field() };
    const scope = { settingsSpec: spec, byId: id => fields[id] ?? null, originalSettings: settings, readProfileForm: () => settings?.profile ?? {} };
    const made_here = pageFunctions(html, ['settingValue', 'followEdition', 'readForm', 'changedSettings'], scope);
    for (const [id, input] of Object.entries(fields)) input.value = String(made_here.settingValue(settings, id.slice(2)) ?? '');
    made_here.followEdition('f-');
    return {
        fields, ...made_here,
        read: () => made_here.readForm('f-'),
        pick(edition) { fields['f-minecraft_edition'].value = edition; for (const heard of fields['f-minecraft_edition'].listeners) heard(); },
    };
}
const asked = answer => ({ ...answer.settings, ...answer.entered });

test('a form shows a value nobody set as empty, says what the edition gives, and sends it back unset', async () => {
    await stopped('shown', { minecraft_edition: 'java', minecraft_version: null, port: null });
    const f = form(asked(await ask('get-settings', 'shown')));
    assert.equal(f.fields['f-port'].value, '');
    assert.equal(f.fields['f-port'].placeholder, String(JAVA.port));
    assert.equal(f.fields['f-minecraft_version'].value, '');
    assert.equal(f.fields['f-minecraft_version'].placeholder, JAVA.minecraft_version);
    assert.deepEqual(server_of(f.read()), { minecraft_version: null, port: null });
    f.pick('bedrock');
    assert.equal(f.fields['f-port'].placeholder, String(DEFAULT_BEDROCK_PORT));
    assert.equal(f.fields['f-minecraft_version'].placeholder, 'auto');
});

test('picking another edition takes the old one\'s values out of the form, and picking it again brings them back', () => {
    const f = form({ minecraft_edition: 'java', minecraft_version: '26.3', port: 55916 });
    f.pick('bedrock');
    assert.deepEqual(server_of(f.read()), { minecraft_version: null, port: null });
    f.pick('java');
    assert.deepEqual(server_of(f.read()), { minecraft_version: '26.3', port: 55916 });
    // what was typed stays, and so do values of no edition
    f.fields['f-minecraft_version'].value = '1.26.70';
    f.pick('bedrock');
    assert.deepEqual(server_of(f.read()), { minecraft_version: '1.26.70', port: null });
    const own = form({ minecraft_edition: 'java', minecraft_version: 'auto', port: 25570 });
    own.pick('bedrock');
    assert.deepEqual(server_of(own.read()), { minecraft_version: 'auto', port: 25570 });
});

test('the new-agent form starts with the edition of the first agent, or of settings.js when there is none', async () => {
    assert.equal(form({}, { minecraft_edition: 'bedrock' }).fields['f-minecraft_edition'].value, 'bedrock');
    const first = { host: 'b.example', minecraft_edition: 'bedrock', minecraft_version: '1.26.70', port: 19140, auth: 'offline' };
    let filled;
    const el = () => ({ value: '', innerHTML: '', add() {}, append() {}, focus() {} });
    const els = new Proxy({}, { get: (all, id) => all[id] ??= el() });
    const scope = {
        socket: { emit: (_event, _name, callback) => callback({ settings: { ...first, port: 1 }, entered: enteredIn(first) }) },
        settingsSpec: specFor(file_spec, {}), currentAgents: [{ name: 'andy', host: 'b.example', port: 1 }],
        createProfile: {}, createDefaults: {}, createCopy: null, DEFAULT_MODEL: 'a', COPY: 'bot:', CREATE_MAIN: new Set(), PROFILE_PROMPTS: [],
        createDialog: { querySelectorAll: () => [], showModal() {} }, document: { createElement: el }, Option: class {}, baseLabel: String, esc: String,
        createFields: () => [], onCreateInput() {}, onCreateBase() {}, setCreateStatus() {}, async loadCreateDefaults() {},
        byId: id => els[id], buildForm: (_form, values) => { filled = values; }, followEdition() {},
    };
    await pageFunctions(html, ['askSettings', 'settingValue', 'openCreateDialog'], scope).openCreateDialog();
    assert.equal(filled.minecraft_edition, 'bedrock');
    assert.equal(filled.minecraft_version, '1.26.70');
    assert.equal(els['create-port'].value, 19140, 'the port as it was set');
});

test('an agent\'s status names the server its bot connects to', { timeout: 60000 }, async () => {
    const status = new Promise(resolve => page.on('agents-status', agents => {
        const agent = agents.find(a => a.name === 'listed');
        if (agent) resolve(agent);
    }));
    made.add('listed');
    registerAgent({ host: '127.0.0.1', minecraft_edition: 'bedrock', profile: { name: 'listed' } }, 3000, 'token');
    assert.deepEqual(server_of(await status), BEDROCK);
});
