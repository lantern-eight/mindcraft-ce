// SPDX-License-Identifier: CC0-1.0
// What the browser view draws blocks with, made from a game client: one picture that holds every block texture, and
// each block's models, with where in that picture each face finds its texture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { needsViewerPackages } from '../helpers/viewer_packages.js';

const options = { skip: needsViewerPackages };
const { buildBlockAssets } = needsViewerPackages ? {} : await import('../../src/agent/browser_view/block_assets.js');
const { smallClientJar, SMALL_CLIENT } = needsViewerPackages ? {} : await import('../helpers/small_client.js');
const { loadImage, createCanvas } = needsViewerPackages ? {} : await import('canvas');

/** The color in the middle of the piece of the atlas a face is drawn with. */
async function colorOf(assets, texture) {
    const image = await loadImage(assets.atlas);
    const canvas = createCanvas(image.width, image.height);
    const pen = canvas.getContext('2d');
    pen.drawImage(image, 0, 0);
    const at = [(texture.u + texture.su / 2) * image.width, (texture.v + texture.sv / 2) * image.height];
    return '#' + [...pen.getImageData(Math.floor(at[0]), Math.floor(at[1]), 1, 1).data.slice(0, 3)].map(part => part.toString(16).padStart(2, '0')).join('');
}
const upFace = variant => variant.model.elements[0].faces.up.texture;

test('each face is given its own texture\'s place in the atlas', options, async () => {
    const assets = await buildBlockAssets(smallClientJar());
    assert.equal(await colorOf(assets, upFace(assets.blocks.stone.variants[''][0])), '#808080');
    assert.equal(await colorOf(assets, upFace(assets.blocks.lamp.variants['lit=true'])), '#ffff00');
    assert.equal(assets.blocks.stone.variants[''][1].y, 180, 'a variant keeps its turn');
});

test('a texture named with how it is drawn is read by its name', options, async () => {
    const assets = await buildBlockAssets(smallClientJar());
    assert.equal(await colorOf(assets, upFace(assets.blocks.glass.variants[''])), '#ffffff');
});

test('a texture larger than 16 pixels keeps its detail, and an animated one is its first frame', options, async () => {
    const assets = await buildBlockAssets(smallClientJar());
    const { width, height } = await loadImage(assets.atlas);
    const lamp = upFace(assets.blocks.lamp.variants['lit=true']);
    assert.deepEqual([lamp.su * width, lamp.sv * height], [32, 32]);
});

test('a block nobody has a model for is drawn with the missing texture', options, async () => {
    const assets = await buildBlockAssets(smallClientJar());
    assert.ok(upFace(Object.values(assets.blocks.missing_texture.variants)[0]).su > 0);
});

test('a model that names a texture the client lacks is drawn with the missing texture, not left out', options, async () => {
    const { 'textures/block/stone.png': _gone, ...rest } = SMALL_CLIENT;
    const assets = await buildBlockAssets(smallClientJar(rest));
    const missing = upFace(Object.values(assets.blocks.missing_texture.variants)[0]);
    assert.deepEqual(upFace(assets.blocks.stone.variants[''][0]), missing);
});

test('a sign hung at a slant, turned about three axes at once, is one turn about the upright axis', options, async () => {
    const files = { ...SMALL_CLIENT, 'models/block/stone.json': { textures: { all: 'minecraft:block/stone' },
        elements: [{ from: [0, 0, 0], to: [16, 16, 0], rotation: { x: 180, y: -67.5, z: -180, origin: [8, 0, 8] }, faces: { north: { texture: '#all' } } }] } };
    const assets = await buildBlockAssets(smallClientJar(files));
    assert.deepEqual(assets.blocks.stone.variants[''][0].model.elements[0].rotation, { axis: 'y', angle: 247.5, origin: [8, 0, 8] });
});
