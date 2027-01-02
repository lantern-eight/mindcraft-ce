// SPDX-License-Identifier: CC0-1.0
// The settings forms in sections (src/mindcraft/public/settings_sections.js): every setting in one of them, what a
// section's switch does to the settings in it, what is said of a setting that does nothing, and the search.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pageFunctions, pageText } from '../helpers/page_script.js';
import { visionSettings } from '../../src/agent/vision/vision_settings.js';

const spec = JSON.parse(readFileSync(new URL('../../src/mindcraft/public/settings_spec.json', import.meta.url), 'utf8'));
const defaults = () => structuredClone(Object.fromEntries(Object.entries(spec).map(([key, cfg]) => [key, cfg.default])));

// The script is only declarations until the page starts it, so all of it can be made here, with stand-ins for the page's own.
const NAMES = ['SETTING_SECTIONS', 'SETTING_NEEDS', 'PROFILE_DECIDES', 'settingInForce', 'sectionInUse', 'settingChanged', 'settingIdle', 'flippedBy', 'flipState',
    'nextFlip', 'openPicks', 'picksToKeep', 'keepPicks', 'settingFound', 'flipSection', 'onSectionField', 'drawSections', 'SECTION_FORMS'];
function sections({ stored = {}, blocked = false, ...page } = {}) {
    const localStorage = {
        getItem(key) { if (blocked) throw new Error('blocked'); return stored[key] ?? null; },
        setItem(key, value) { if (blocked) throw new Error('blocked'); stored[key] = value; },
    };
    const scope = { settingsSpec: spec, localStorage, byId: () => null, readForm: () => ({}), originalSettings: null, createProfile: {}, ...page };
    pageFunctions(pageText('index.html'), ['settingValue'], scope);
    const made = new Function(...Object.keys(scope), `${pageText('settings_sections.js')}\nreturn { ${NAMES.join(', ')} };`)(...Object.values(scope));
    return { ...made, stored, section: id => made.SETTING_SECTIONS.find(section => section.id === id) };
}

// the settings buildForm makes a field for under Advanced
const [, main] = pageText('index.html').match(/const CREATE_MAIN = new Set\(\[(.*?)\]\)/);
const fielded = Object.keys(spec).filter(key => key !== 'profile' && spec[key].applies !== 'app' && !main.includes(`'${key}'`));

test('every setting under Advanced is in one section, and in one alone', () => {
    const listed = sections().SETTING_SECTIONS.flatMap(({ parent, keys }) => parent ? [parent, ...keys] : keys);
    assert.deepEqual(fielded.filter(key => !listed.includes(key)), [], 'put these in a section of settings_sections.js');
    assert.deepEqual(listed.filter(key => !fielded.includes(key)), [], 'these have no field');
    assert.deepEqual(listed.filter((key, i) => listed.indexOf(key) !== i), [], 'these are in two');
});

test('a section has one kind of switch, and its settings change without a restart', () => {
    const { SETTING_SECTIONS, flippedBy } = sections();
    assert.deepEqual(SETTING_SECTIONS.filter(section => section.flips).map(({ id }) => id), ['travel', 'work', 'alive', 'told']);
    for (const section of SETTING_SECTIONS) {
        assert.ok(!(section.flips && section.parent), section.id);
        assert.equal(flippedBy(section).length > 1, section.flips === true, section.id);
        for (const key of flippedBy(section)) assert.equal(spec[key].applies, 'live', key);
    }
});

test('what a setting needs is a setting, with a value it can have', () => {
    const { SETTING_NEEDS, SETTING_SECTIONS, PROFILE_DECIDES } = sections();
    const needs = [...Object.values(SETTING_NEEDS).flat(), ...SETTING_SECTIONS.filter(({ parent }) => parent).map(({ parent, value }) => ({ key: parent, is: value }))];
    for (const { key, is, not, met, why } of needs) {
        if (met) { assert.ok(spec[key] && why, key); continue; }
        const value = is ?? not;
        assert.ok(spec[key]?.options ? spec[key].options.includes(value) : spec[key]?.type === 'boolean' && value === true, key);
    }
    for (const key of [...Object.keys(SETTING_NEEDS), ...PROFILE_DECIDES]) assert.ok(spec[key], key);
});

test('a bot as it ships has nothing to say of itself but what waits for the Brain, a map or a companion', () => {
    const { SETTING_SECTIONS, settingIdle, settingChanged } = sections();
    const values = defaults();
    for (const section of SETTING_SECTIONS) for (const key of section.keys) {
        assert.equal(settingChanged(values, key), false, key);
        if (section.id !== 'brain' && section.id !== 'map' && key !== 'wishes') assert.equal(settingIdle(values, {}, key, section), '', key);
    }
});

test('a setting that does nothing says what it needs, while it is on', () => {
    const { settingIdle, section } = sections();
    const idle = (key, given, profile = {}, id = null) => settingIdle({ ...defaults(), ...given }, profile, key, id && section(id));
    for (const key of ['store_and_fetch', 'share_chests']) assert.equal(idle(key, { chest_sorting: false, [key]: true }), 'Does nothing while chest_sorting is off');
    assert.equal(idle('store_and_fetch', { chest_sorting: false, store_and_fetch: false }), '');
    assert.equal(idle('fair_play_custom', { fair_play_custom: { ores_through_walls: true } }), 'Does nothing unless fair_play is custom');
    assert.equal(idle('fair_play_custom', { fair_play: 'custom', fair_play_custom: { ores_through_walls: true } }), '');
    assert.equal(idle('native_vision', { native_vision: true, allow_vision: true }), 'Does nothing while fair_play is strict');
    assert.equal(idle('vision_image_width', { vision_image_width: 400 }), 'Does nothing while native_vision is off');
    assert.equal(idle('vision_image_width', { vision_image_width: 400, native_vision: true }), '');
    for (const key of ['topography_far_line', 'topography_max_chars', 'topography_render_chunks', 'topography_perception_materials', 'topography_perception_timeout_ms']) {
        const map = { cartography_enabled: true, [key]: spec[key].type === 'boolean' ? true : 7 };
        assert.equal(idle(key, { ...map, topography_perception: false }, {}, 'map'), 'Does nothing while topography_perception is off', key);
        assert.equal(idle(key, map, {}, 'map'), '', key);
        assert.equal(idle(key, { ...map, topography_perception: false }, { topography_perception: true }, 'map'), '', key);
    }
    assert.match(idle('defend_friends', { agent_mode: '' }), /companion or a helper/);
    assert.equal(idle('defend_friends', { agent_mode: 'helper' }), '');
    assert.equal(idle('people', { agent_mode: 'helper' }, {}, 'companion'), 'Does nothing unless agent_mode is companion');
    assert.match(idle('use_brain_agent', { use_brain_agent: true, use_function_calling: false }), /can't start/);
});

test('the model\'s own camera is there under custom fair play only when that lets the bot see all, as the bot has it', () => {
    const { settingIdle } = sections();
    const camera = { native_vision: true, allow_vision: true };
    const cases = [[{ fair_play: 'off' }], [{ fair_play: 'strict' }], [{ fair_play: 'custom' }], [{ fair_play: 'custom', fair_play_custom: { sight: 'all' } }],
        [{ fair_play: 'custom', fair_play_custom: { sight: 'rays' } }], [{ fair_play: 'strict', fair_play_custom: { sight: 'all' } }],
        [{ fair_play: 'custom' }, { fair_play_custom: { sight: 'all' } }], [{ fair_play: 'custom', fair_play_custom: { sight: 'all' } }, { fair_play_custom: {} }],
        [{ fair_play: 'off', fair_play_custom: { ores_through_walls: true } }]];
    for (const [given, profile = {}] of cases) {
        const values = { ...defaults(), ...camera, ...given };
        assert.equal(settingIdle(values, profile, 'native_vision') === '', visionSettings(profile, values).nativeVision, JSON.stringify([given, profile]));
    }
});

test('what a profile says of narration counts for the settings of it', () => {
    const { settingIdle } = sections();
    const values = { ...defaults(), tool_narration: 'none', tool_narration_every: 9 };
    assert.equal(settingIdle(values, {}, 'tool_narration_every'), 'Does nothing unless tool_narration is periodic');
    assert.equal(settingIdle(values, { tool_narration: 'periodic' }, 'tool_narration_every'), '');
});

test('where the profile decides, its value is the one that counts', () => {
    const { sectionInUse, settingIdle, section } = sections();
    const values = defaults();
    assert.equal(sectionInUse(section('brain'), values, {}), false);
    assert.equal(sectionInUse(section('brain'), values, { use_brain_agent: true }), true);
    assert.equal(sectionInUse(section('companion'), values, { agent_mode: 'helper' }), false);
    assert.equal(settingIdle(values, { use_brain_agent: true }, 'goal_keeping', section('brain')), '');
    assert.match(settingIdle({ ...values, use_function_calling: false }, { use_brain_agent: true }, 'use_brain_agent'), /can't start/, 'also where it is the profile that turns it on');
    // chest sorting goes by the setting alone, whatever a profile says
    assert.equal(settingIdle({ ...values, chest_sorting: false }, { chest_sorting: true }, 'store_and_fetch', section('work')), 'Does nothing while chest_sorting is off');
});

test('changed is what is not at its default, in whatever order it was written', () => {
    const { settingChanged } = sections({ settingsSpec: { ...spec, minecraft_version: { ...spec.minecraft_version, follows_edition: {} } } });
    const { protect_builds, ...rest } = spec.good_neighbor.default;
    assert.equal(settingChanged({ good_neighbor: { ...rest, protect_builds } }, 'good_neighbor'), false);
    assert.equal(settingChanged({ good_neighbor: { ...rest, protect_builds: !protect_builds } }, 'good_neighbor'), true);
    assert.equal(settingChanged({ blocked_actions: ['!attack'] }, 'blocked_actions'), true);
    assert.equal(settingChanged({ minecraft_version: null }, 'minecraft_version'), false, 'left to the edition');
    assert.equal(settingChanged({}, 'decisions'), true, 'a text that can\'t be read has no value');
});

/** A form of these settings, whose switch for a section can be pressed, and whose settings can be flicked by hand. It can be
 * filled afresh with what it opened with (`discard`), or applied. */
function form(id, given, options = {}) {
    const opened = { ...defaults(), ...given }, values = { ...opened }, heard = [];
    const field = key => ({ id: `agent-${key}`, get checked() { return values[key]; }, set checked(on) { values[key] = on; }, dispatchEvent(event) { heard.push(key); made.onSectionField('agent-', this); } });
    const made = sections({ byId: elId => field(elId.replace('agent-', '')), readForm: () => ({ ...values }), originalSettings: { profile: { name: 'andy' } }, ...options });
    const keys = made.flippedBy(made.section(id));
    made.openPicks('agent-', values);
    return { ...made, values, heard, on: () => keys.filter(key => values[key]), press: () => made.flipSection('agent-', made.section(id)),
        flick(key) { values[key] = !values[key]; made.onSectionField('agent-', field(key)); },
        discard() { Object.assign(values, opened); made.openPicks('agent-', values); },
        apply() { made.keepPicks('andy', made.picksToKeep('agent-', values)); } };
}

test('the switch turns a section off and on, and the form hears of it', () => {
    const page = form('work', {});
    page.press();
    assert.deepEqual(page.on(), []);
    assert.equal(page.values.threat_reflexes, true, 'another section is left alone');
    assert.equal(page.heard.length, 1);
    page.press();
    assert.deepEqual(page.on(), ['chest_sorting', 'store_and_fetch', 'stash_valuables', 'hand_overs', 'smelting', 'farming', 'build_plans']);
});

test('a mixed section goes on, off, and back to what the user had picked', () => {
    const page = form('travel', { trips: false, corridors_custom: { heights: false } });
    const picked = page.on();
    page.press();
    assert.equal(page.on().length, 6);
    page.press();
    assert.deepEqual(page.on(), []);
    page.press();
    assert.deepEqual(page.on(), picked);
    assert.deepEqual(page.values.corridors_custom, { heights: false }, 'what is no switch keeps its value');
});

const allOff = ({ flippedBy, section }, id) => Object.fromEntries(flippedBy(section(id)).map(key => [key, false]));

test('the picks are there the next time the page is opened, for that bot alone', () => {
    const stored = {};
    const first = form('travel', { trips: false }, { stored });
    first.press();
    first.press();
    first.apply();
    const off = allOff(first, 'travel');
    const again = form('travel', off, { stored });
    again.press();
    assert.deepEqual(again.on(), ['corridors', 'explore', 'find_players', 'stuck_recovery', 'tool_care']);
    const other = form('travel', off, { stored, originalSettings: { profile: { name: 'other' } } });
    other.press();
    assert.equal(other.on().length, 6);
});

test('what was not applied leaves the picks as they were', () => {
    const stored = {};
    const first = form('alive', { nights: false }, { stored });
    first.press();
    first.press();
    assert.deepEqual(stored, {}, 'nothing is kept before Apply');
    first.apply();
    const page = form('alive', allOff(first, 'alive'), { stored });
    page.flick('nights');
    page.discard();
    page.press();
    assert.deepEqual(page.on(), ['threat_reflexes', 'safety_back', 'defend_friends', 'sleep_by_itself', 'death_recovery']);
    page.flick('nights'); // and closed like that
    const again = form('alive', allOff(first, 'alive'), { stored });
    again.press();
    assert.deepEqual(again.on(), ['threat_reflexes', 'safety_back', 'defend_friends', 'sleep_by_itself', 'death_recovery']);
});

test('picks are forgotten once the section is applied with any of it on', () => {
    const stored = {};
    const first = form('alive', { nights: false }, { stored });
    first.press();
    first.apply();
    const page = form('alive', {}, { stored });
    page.press();
    page.press();
    assert.equal(page.on().length, 6);
    page.press();
    page.apply();
    const again = form('alive', allOff(first, 'alive'), { stored });
    again.press();
    assert.equal(again.on().length, 6);
});

test('picks kept from before do not come back in a section that has been all on since', () => {
    const stored = { mindcraft_section_picks: JSON.stringify({ andy: { alive: ['nights'] } }) };
    const page = form('alive', {}, { stored });
    page.press();
    page.press();
    assert.equal(page.on().length, 6);
});

test('a setting flicked by hand is a new pick, and the old ones are forgotten', () => {
    const page = form('alive', { nights: false });
    page.press();
    page.press();
    page.flick('nights');
    page.flick('nights');
    page.press();
    assert.equal(page.on().length, 6);
});

test('without the browser\'s storage the picks last as long as the page', () => {
    const page = form('alive', { nights: false }, { blocked: true });
    page.press();
    page.press();
    page.apply();
    page.openPicks('agent-', page.values); // the dialog, opened again
    page.press();
    assert.deepEqual(page.on(), ['threat_reflexes', 'safety_back', 'defend_friends', 'sleep_by_itself', 'death_recovery']);
});

test('the search finds a setting by any words of its name or what it is, however they are written', () => {
    const { settingFound } = sections();
    const text = ['store_and_fetch', spec.store_and_fetch.description];
    for (const typed of ['store_and', 'Store and Fetch', 'fetch', 'fetch store', 'putting away']) assert.ok(settingFound(typed, ...text), typed);
    assert.ok(!settingFound('store creeper', ...text));
});

/** A form with these settings drawn in it, whose rows say whether they are shown. */
function drawnForm(id, given, profile = {}) {
    const values = { ...defaults(), ...given };
    const node = (key = '') => { const inside = {}; return { hidden: false, textContent: key, title: '', classList: { toggle() {} }, append() {}, setAttribute() {},
        querySelector: what => inside[what] ??= node(key) }; };
    const made = sections({ byId: () => null, readForm: () => ({ ...values }), document: { createElement: () => node() }, originalSettings: { profile } });
    const section = made.section(id), el = node();
    const rows = section.keys.map(key => ({ key, row: node(key) }));
    const shown = () => rows.filter(({ row }) => !row.hidden).map(({ key }) => key);
    const page = Object.assign(made.SECTION_FORMS['agent-'], { search: { value: '' }, only: { checked: false }, drawn: [{ section, el, rows }] });
    made.drawSections('agent-');
    return { shown, el, warning: () => el.querySelector('.section-note.warn').textContent, set(key, value) { values[key] = value; made.onSectionField('agent-', { id: `agent-${key}` }); },
        only(on) { page.only.checked = on; made.onSectionField('agent-', page.only); }, search(text) { page.search.value = text; made.onSectionField('agent-', page.search); } };
}

test('a field stays in view while it is changed, until something else is looked for', () => {
    const page = drawnForm('models', { max_messages: 30 });
    page.only(true);
    assert.deepEqual(page.shown(), ['max_messages']);
    page.set('max_messages', spec.max_messages.default); // emptied, on the way to another number
    assert.deepEqual(page.shown(), ['max_messages']);
    assert.equal(page.el.hidden, false);
    page.set('max_messages', 40);
    page.set('max_messages', spec.max_messages.default);
    page.search('m');
    assert.deepEqual(page.shown(), []);
    page.search('');
    page.only(false);
    page.only(true);
    assert.equal(page.el.hidden, true);
});

test('a section whose head holds the setting stays too', () => {
    const page = drawnForm('brain', { use_brain_agent: true });
    page.only(true);
    assert.equal(page.el.hidden, false);
    page.set('use_brain_agent', false);
    assert.equal(page.el.hidden, false);
    page.only(true);
    assert.equal(page.el.hidden, true);
});

test('a section says when the profile sets what is in its head to something else', () => {
    const warning = (agent_mode, own) => drawnForm('companion', { agent_mode }, { agent_mode: own }).warning();
    assert.equal(warning('companion', 'helper'), 'Its profile sets agent_mode to helper, which counts over this');
    assert.equal(warning('companion', false), 'Its profile sets agent_mode to neither, which counts over this');
    for (const own of [false, '', null, undefined]) assert.equal(warning('', own), '', String(own));
    assert.match(drawnForm('brain', { use_function_calling: false }, { use_brain_agent: true }).warning(), /can't start.*Its profile sets use_brain_agent to true/);
});

test('buildForm hands each form it has filled over to its sections', () => {
    const handed = [];
    const node = () => ({ append() {}, appendChild() {}, add() {}, classList: { add() {} }, addEventListener() {} });
    const scope = { settingsSpec: spec, settingValue: () => null, Option: class {}, document: { createElement: node }, whenTag: () => null,
        intoSections: (...args) => handed.push(args) };
    const el = node();
    pageFunctions(pageText('index.html'), ['buildForm'], scope).buildForm(el, {}, 'agent-', null);
    assert.deepEqual(handed, [[el, 'agent-']]);
});
