// SPDX-License-Identifier: CC0-1.0
// The skyline: which pieces of far land a player standing where the bot stands would see.
import test from 'node:test';
import assert from 'node:assert/strict';
import { skyline, skylineFrom } from '../../src/agent/perception/skyline.js';
import { screenOf } from '../../src/agent/perception/sight.js';

const eye = { x: 8, y: 66, z: 8 };
/** Land from a function of the piece: its height, or null where nothing is loaded. */
const land = heightAt => (px, pz) => { const y = heightAt(px, pz); return y === null ? null : { y, wet: y < 63 ? 1 : 0 }; };
const has = (seen, tx, tz) => seen.find(piece => piece.tx === tx && piece.tz === tz) ?? null;

test('over a plain every piece in range is seen, with its height, and none beyond it', () => {
    const seen = skylineFrom({ eye, groundAt: land(() => 64), range: 96 });
    assert.equal(has(seen, 5, 0).y, 64);
    assert.ok(has(seen, -4, 3));
    assert.equal(has(seen, 7, 0), null, 'beyond the range');
    assert.equal(has(seen, 0, 0), null, 'the piece the bot stands in is not far off');
});

test('a ridge hides the valley behind it, and not the peak behind that', () => {
    // A ridge at px 3, 20 blocks over the eye; a valley behind it; a peak at px 8 higher than the ridge's line.
    const groundAt = land(px => (px === 3 ? 86 : px === 8 ? 140 : 64));
    const seen = skylineFrom({ eye, groundAt });
    assert.equal(has(seen, 3, 0).y, 86, 'the ridge');
    assert.equal(has(seen, 5, 0), null, 'the valley behind it');
    assert.equal(has(seen, 8, 0).y, 140, 'the peak over it');
    assert.ok(has(seen, 2, 0), 'the land before it');
});

test('land that is not loaded is neither seen nor in the way', () => {
    const seen = skylineFrom({ eye, groundAt: land(px => (px === 2 ? null : 64)) });
    assert.equal(has(seen, 2, 0), null);
    assert.ok(has(seen, 4, 0));
});

test('water is seen as water', () => {
    const seen = skylineFrom({ eye, groundAt: land(px => (px >= 4 ? 62 : 64)) });
    assert.equal(has(seen, 5, 0).wet, 1);
    assert.equal(has(seen, 2, 0).wet, 0);
});

test('with a player\'s screen only the land the bot faces is seen', () => {
    // Facing east (+x): mineflayer's yaw for that is -90 degrees.
    const screen = screenOf(-Math.PI / 2, 0, 70);
    const seen = skylineFrom({ eye, groundAt: land(() => 64), screen });
    assert.ok(has(seen, 6, 0), 'ahead');
    assert.ok(has(seen, 5, 3), 'ahead and a little to the side');
    assert.equal(has(seen, -6, 0), null, 'behind');
    assert.equal(has(seen, 0, 6), null, 'to the side');
});

/** A bot over land that is `layers`: each the lowest y of a block, and its name, from the top down. */
function botOver(layers) {
    return {
        entity: { position: { x: 8, y: -60, z: 8 }, eyeHeight: 1.62 },
        registry: { blocksByName: { grass_block: { boundingBox: 'block' } } },
        blockAt: ({ y }) => ({ name: y < -64 ? 'air' : layers.find(([from]) => y >= from)?.[1] ?? 'air' }),
    };
}

test('the land of a flat world is seen, which lies a few blocks over the bottom of the world', () => {
    const inView = skyline(botOver([[-60, 'air'], [-64, 'grass_block']]), { getPerception: () => null, range: 64 });
    assert.equal(has(inView(), 3, 0)?.y, -60);
});

test('where there is nothing down to the bottom of the world there is no land', () => {
    const inView = skyline(botOver([[-64, 'air']]), { getPerception: () => null, range: 64 });
    assert.deepEqual(inView(), []);
});
