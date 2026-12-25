// SPDX-License-Identifier: CC0-1.0
// What the browser view draws blocks with, made from a game client: an atlas of the block textures, and the models
// of every block's states with each face's place in the atlas.
//
// prismarine-viewer builds the models (its modelsBuilder.js, which puts a model together from its parents). It was
// written for the game's older model files, so what the newer ones say in another way is put in those terms first.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { packTextures } from './atlas.js';

const require = createRequire(import.meta.url);
const { prepareBlocksStates } = require('prismarine-viewer/viewer/lib/modelsBuilder.js');

const WANTED = /^assets\/minecraft\/(blockstates|models\/block|textures\/block)\/([^/]+)\.(json|png)$/;
const MISSING = 'missing_texture';

/**
 * @param {Buffer} jar - a game client's jar
 * @returns {Promise<{atlas: Buffer, blocks: object}>} the atlas as a PNG, and the block states by block name, as
 *   prismarine-viewer's mesher reads them
 */
export async function buildBlockAssets(jar) {
    const { blockstates, models, textures } = readClient(jar);
    textures[MISSING] = await readFile(require.resolve('prismarine-viewer/viewer/lib/missing_texture.png'));
    const { image, places } = await packTextures(textures);
    // A texture the client doesn't have is drawn as the missing one, as the game does.
    const placeOf = new Proxy(places, { get: (all, name) => all[name] ?? all[MISSING] });
    const blocks = prepareBlocksStates({ blocksStates: blockstates, blocksModels: models }, { json: { textures: placeOf } });
    return { atlas: image, blocks };
}

function readClient(jar) {
    const found = { blockstates: {}, 'models/block': {}, 'textures/block': {} };
    for (const [path, bytes] of Object.entries(unzipSync(jar, { filter: ({ name }) => WANTED.test(name) }))) {
        const [, folder, name, kind] = WANTED.exec(path);
        found[folder][name] = kind === 'png' ? Buffer.from(bytes) : JSON.parse(strFromU8(bytes));
    }
    const models = Object.fromEntries(Object.entries(found['models/block']).map(([name, model]) => [name, inOlderTerms(model)]));
    return { blockstates: found.blockstates, models, textures: found['textures/block'] };
}

/** A block model as the game's older versions wrote them. */
function inOlderTerms(model) {
    const { textures, elements } = model;
    return {
        ...model,
        // A texture may come with how it is drawn: { sprite, force_translucent }.
        ...textures && { textures: Object.fromEntries(Object.entries(textures).map(([key, texture]) => [key, texture.sprite ?? texture])) },
        ...elements && { elements: elements.map(element => ({ ...element, ...element.rotation && { rotation: aboutOneAxis(element.rotation) } })) },
    };
}

/**
 * A turn about one axis, which is all the mesher knows. The newest models may give an angle for each axis. The one
 * that uses it (a hanging sign's slant) turns half way round about x and z, which together is half a turn about y.
 */
function aboutOneAxis({ x = 0, y = 0, z = 0, ...rotation }) {
    if (rotation.axis) return rotation;
    if (Math.abs(x) === 180 && Math.abs(z) === 180) return { axis: 'y', angle: 180 - y, ...rotation };
    const [axis, angle] = Object.entries({ x, y, z }).find(([, turned]) => turned) ?? ['y', 0];
    return { axis, angle, ...rotation };
}
