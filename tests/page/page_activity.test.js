// SPDX-License-Identifier: CC0-1.0
// The Activity section of an agent's card (src/mindcraft/public/panels.js): how a line of the live log reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { panels, text } from '../helpers/panels.js';

const NAMES = ['lineHTML', 'lineParts', 'thumbsHTML'];
const scope = { argumentsText: args => JSON.stringify(args ?? {}), thumb: () => '', botRuns: { Andy: 'b' } };

test('a tool call reads as its name, what it was given, how it went and what it answered', () => {
    const { lineHTML } = panels(NAMES, scope);
    const line = { id: 'a.1', at: 0, type: 'tool', name: 'digDown', args: { distance: 3 }, status: 'running' };
    assert.match(text(lineHTML('Andy', line)), /digDown {"distance":3} running…$/);
    assert.match(text(lineHTML('Andy', { ...line, status: 'ok', text: 'Dug down 3.', ms: 2300 })), /digDown {"distance":3} 2\.3 s Dug down 3\.$/);
    assert.match(text(lineHTML('Andy', { ...line, status: 'failed', text: 'Lava.', ms: 5 })), /failed Lava\.$/);
});

test('what was said, thought and woken say who, and nobody\'s words are markup', () => {
    const { lineHTML } = panels(NAMES, scope);
    const read = line => text(lineHTML('Andy', { id: 'x"y', at: 0, ...line })).replace(/^[\d: APM ]+/, '');
    assert.equal(read({ type: 'heard', from: 'Steve', text: 'hi <b>' }), 'Steve hi <b>');
    assert.equal(read({ type: 'said', to: 'Bea', text: 'hello' }), 'said to Bea hello');
    assert.equal(read({ type: 'thought', by: 'brain', text: 'wood first' }), 'Brain wood first');
    assert.equal(read({ type: 'job', status: 'done', text: 'Get wood' }), 'job done Get wood');
    assert.doesNotMatch(lineHTML('Andy', { id: 'x"y', at: 0, type: 'heard', from: '<i>', text: '<b>' }), /<i>|<b>\s*<\/span>|"x"y"/);
});

test('a call of the run being recorded has thumbs, with the one that was given marked', () => {
    const { lineHTML } = panels(NAMES, scope);
    const call = { at: 0, type: 'tool', name: 'dig', status: 'ok', rate: true };
    const html = lineHTML('Andy', { ...call, id: 'b.1', rating: 'down' });
    assert.equal(html.match(/<button/g).length, 2);
    assert.match(html, /thumb on" title="A bad call"/);
    assert.doesNotMatch(lineHTML('Andy', { ...call, id: 'a.1' }), /<button/, 'not one from before the bot last started');
    assert.doesNotMatch(lineHTML('Andy', { ...call, id: 'b.2', rate: false }), /<button/);
});

test('a page that was cut off asks again for the logs that are open', () => {
    const on = {}, asked = [];
    const botLines = { Andy: new Map(), Bea: new Map() };
    const nothing = () => {};
    const { startPanels } = panels(['startPanels'], { botLines, socket: { on: (name, fn) => { on[name] = fn; } }, loadLog: n => asked.push(n),
        isPanelOpen: (n, key) => n === 'Andy' && key === 'log', onPanelState: nothing, onBotLine: nothing, startMaps: nothing, startRoutes: nothing, startSetup: nothing, startProjects: nothing });
    startPanels();
    on.connect();
    assert.deepEqual(asked, ['Andy']);
});
