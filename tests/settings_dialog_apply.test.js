// SPDX-License-Identifier: CC0-1.0
// The settings dialog says what Apply will do before it is pressed: which changes a running bot takes up as it plays,
// and which need a restart, now or later.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pageText, pageFunctions } from './helpers/page_script.js';

const html = pageText('index.html');
const spec = JSON.parse(readFileSync(new URL('../src/mindcraft/public/settings_spec.json', import.meta.url), 'utf8'));

const classes = () => { const all = new Set(); return { add: c => all.add(c), remove: c => all.delete(c), contains: c => all.has(c), toggle: (c, on) => (on ? all.add(c) : all.delete(c)) }; };
const element = () => ({ value: '', textContent: '', title: '', hidden: false, disabled: false, dataset: {}, classList: classes() });

/** The dialog open on an agent, with the settings `changed` in its form. */
function dialog({ changed = [], running = true, waiting = [], profile = {} } = {}) {
    const els = new Proxy({}, { get: (all, id) => all[id] ??= element() });
    const sent = [];
    const tags = Object.fromEntries(Object.keys(spec).map(key => [key, element()]));
    const scope = {
        settingsSpec: spec, byId: id => els[id], els, sent, tags,
        settingsAgent: 'andy', originalSettings: { host: 'here', view_only_here: 1, profile: { name: 'andy', modes: { hunting: true } } },
        currentAgents: [{ name: 'andy', in_game: running, socket_connected: running, restart_for: waiting }],
        settingsDialog: { open: true, close() { this.open = false; }, classList: classes() },
        changedSettings: () => changed, whenTags: tags, FIELD_OF: { port: 'host' },
        readForm: () => ({ host: 'there' }), readProfileForm: () => ({ name: 'andy', modes: { hunting: true }, ...profile }),
        socket: { emit: (...args) => sent.push(args) },
        onSettingsInput() {}, refused: [], showRefusal: (...args) => scope.refused.push(args),
        asked: 0, askSetup() { scope.asked++; }, waits: [], setTimeout: fn => scope.waits.push(fn), clearTimeout() {},
    };
    pageFunctions(html, ['settingsAgentOffline', 'drawApply', 'applySettings'], scope);
    scope.drawApply();
    return scope;
}
const shown = ({ els }) => [els.applySettingsBtn.textContent, els.applyOnlyBtn.hidden ? null : els.applyOnlyBtn.textContent];

test('Apply says whether it restarts the bot, and a restart can be put off', () => {
    assert.deepEqual(shown(dialog()), ['Apply', null]);
    assert.deepEqual(shown(dialog({ changed: ['max_messages', 'farming', 'init_message', 'profile'] })), ['Apply', null]);
    assert.deepEqual(shown(dialog({ changed: ['max_messages', 'host'] })), ['Apply and restart', 'Restart later']);
    assert.deepEqual(shown(dialog({ changed: ['host'], running: false })), ['Apply and start', 'Apply']);
});

test('what needs the restart is named, and marked at its field', () => {
    const page = dialog({ changed: ['max_messages', 'port', 'use_brain_agent'] });
    assert.equal(page.els.settingsWhen.textContent, 'Needs a restart: port, use_brain_agent');
    assert.equal(page.tags.host.classList.contains('changed'), true, 'the port stands beside the host, under its name');
    assert.equal(page.tags.use_brain_agent.classList.contains('changed'), true);
    assert.equal(page.tags.auth.classList.contains('changed'), false);
    assert.equal(dialog({ changed: ['max_messages'] }).els.settingsWhen.textContent, '');
    assert.equal(dialog({ changed: ['port'], running: false }).els.settingsWhen.textContent, '', 'one that is not running has nothing to restart');
});

test('what was put off earlier is said when the dialog opens', () => {
    assert.equal(dialog({ waiting: ['host'] }).els.settingsWhen.textContent, 'Waiting for a restart: host');
});

test('the marks are for a bot that is running', () => {
    assert.equal(dialog().settingsDialog.classList.contains('running'), true);
    assert.equal(dialog({ running: false }).settingsDialog.classList.contains('running'), false);
});

test('Apply sends every setting the agent has, with the form\'s over them, and leaves its modes to the bot', () => {
    const page = dialog({ changed: ['host'] });
    page.applySettings(true);
    const [event, name, settings, options] = page.sent[0];
    assert.deepEqual([event, name, options], ['set-agent-settings', 'andy', { start: true }]);
    assert.deepEqual([settings.host, settings.view_only_here], ['there', 1]);
    assert.deepEqual(settings.profile, { name: 'andy' });
    page.applySettings(false, { restart: false });
    assert.deepEqual(page.sent[1][3], { start: false, restart: false });
});

test('while a change waits for what the bot is doing, the dialog says so', () => {
    const page = dialog({ changed: ['farming'] });
    page.applySettings(true);
    assert.equal(page.els.settingsStatus.textContent, 'Applying…');
    page.waits[0]();
    assert.match(page.els.settingsStatus.textContent, /finish what it is doing/);
    page.sent[0].at(-1)({ success: true });
    assert.equal(page.settingsDialog.open, false);
    assert.equal(page.asked, 1, 'what still has to be set up is looked at again');
});

test('an answer that comes after the dialog went on to another agent does not touch it', () => {
    const page = dialog({ changed: ['farming'] });
    page.applySettings(true);
    page.originalSettings = { profile: { name: 'other' } };
    page.sent[0].at(-1)({ success: true });
    assert.equal(page.settingsDialog.open, true);
    page.applySettings(true);
    page.originalSettings = { profile: { name: 'yet another' } };
    page.sent[1].at(-1)({ success: false, error: 'no such rule' });
    assert.deepEqual(page.refused, [['andy', 'no such rule']]);
});

test('a setting an agent has no use for has no field', () => {
    const made = [];
    const node = () => ({ append() {}, appendChild() {}, add() {}, classList: classes(), addEventListener() {}, style: {} });
    const scope = {
        settingsSpec: spec, settingValue: () => null, Option: class {},
        document: { createElement: tag => { const el = node(); if (tag !== 'div') made.push(el); return el; } },
        whenTag: () => null, whenTags: {},
    };
    pageFunctions(html, ['buildForm'], scope).buildForm(node(), {}, 'agent-', null);
    const ids = made.map(el => el.id).filter(Boolean);
    assert.ok(ids.includes('agent-max_messages'));
    for (const key of ['mindserver_port', 'auto_open_ui', 'profiles']) assert.ok(!ids.includes(`agent-${key}`), key);
});

test('a card\'s restart button says what waits for it', () => {
    const button = element();
    const scope = { agentEl: () => button };
    const { drawRestart } = pageFunctions(html, ['drawRestart'], scope);
    drawRestart({ name: 'andy', restart_for: ['host', 'port'] });
    assert.equal(button.title, 'Restart to use the new host, port');
    assert.equal(button.classList.contains('waiting'), true);
    drawRestart({ name: 'andy', restart_for: [] });
    assert.equal(button.title, 'Restart');
    assert.equal(button.classList.contains('waiting'), false);
});

test('a profile field sent back untouched is what it was, and false typed in one is no text', () => {
    const profile = { name: 'andy', embedding: false, model: 'one', cooldown: 5, code_model: { api: 'x', model: 'y' } };
    const fields = [{ key: 'embedding', type: 'model' }, { key: 'code_model', type: 'model' }, { key: 'vision_model', type: 'model' }, { key: 'cooldown', type: 'number' }];
    const inputs = Object.fromEntries(fields.map(({ key }) => ['profile-' + key, { value: '' }]));
    const scope = { originalSettings: { profile }, PROFILE_FIELDS: fields, PROFILE_PROMPTS: [], profileDefaults: {}, byId: id => inputs[id] ?? null,
        asText: value => (value === undefined || value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)) };
    const { readProfileForm } = pageFunctions(html, ['readProfileForm'], scope);
    for (const { key } of fields) inputs['profile-' + key].value = scope.asText(profile[key]);
    assert.deepEqual(readProfileForm(), profile);
    inputs['profile-embedding'].value = 'openai';
    inputs['profile-vision_model'].value = 'two';
    inputs['profile-code_model'].value = '';
    assert.deepEqual(readProfileForm(), { name: 'andy', embedding: 'openai', model: 'one', cooldown: 5, vision_model: 'two' });
    profile.embedding = 'openai';
    inputs['profile-embedding'].value = 'false';
    assert.equal(readProfileForm().embedding, false);
});
