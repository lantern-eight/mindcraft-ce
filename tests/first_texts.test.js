// SPDX-License-Identifier: CC0-1.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { noteFirstText, TEXTS_KEPT, PLACES_KEPT } from './helpers/first_texts.js';

test('a trip keeps the first texts at each place its walks end at, not the hundreds after', () => {
    const places = [];
    for (let i = 0; i < 300; i++) noteFirstText(places, { x: 10.5, y: 53, z: -4.5 + (i % 3) }, `walk ${i}`, i);
    assert.equal(places.length, 1);
    assert.deepEqual(places[0].at, [11, 53, -4]);
    assert.deepEqual(places[0].texts.map(entry => entry.text), ['walk 0', 'walk 1', 'walk 2']);
    assert.equal(places[0].texts.length, TEXTS_KEPT);
});

test('a walk that ends more than six blocks from every place noted starts a new place', () => {
    const places = [];
    assert.equal(noteFirstText(places, { x: 0, y: 64, z: 0 }, 'first', 5), true);
    assert.equal(noteFirstText(places, { x: 4, y: 64, z: 4 }, 'near the first', 9), true);
    assert.equal(noteFirstText(places, { x: 0, y: 53, z: 0 }, 'down the pocket', 40), true);
    assert.deepEqual(places.map(place => place.texts.map(entry => `${entry.t} ${entry.text}`)),
        [['5 first', '9 near the first'], ['40 down the pocket']]);
});

test('a trip that ends walks all over the map keeps a bounded number of places', () => {
    const places = [];
    for (let i = 0; i < 40; i++) noteFirstText(places, { x: i * 20, y: 64, z: 0 }, `walk ${i}`, i);
    assert.equal(places.length, PLACES_KEPT);
    assert.equal(noteFirstText(places, { x: 0, y: 64, z: 0 }, 'back at the first', 50), true, 'a place already noted still takes its first texts');
});
