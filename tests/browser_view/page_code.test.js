// SPDX-License-Identifier: CC0-1.0
// The page's code, put together from prismarine-viewer's source and the page's own (page_code.js). The meshing worker
// is run as it is built, as a browser would: blocks go in as the bot's side sends them, and shapes come out.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { Vec3 } from 'vec3';
import registryFactory from 'prismarine-registry';
import chunkFactory from 'prismarine-chunk';
import { drawnWorldOf } from '../../src/agent/browser_view/drawn_world.js';
import { GAME_VERSION } from '../helpers/game_version.js';
import { needsViewerPackages } from '../helpers/viewer_packages.js';

const options = { skip: needsViewerPackages };
const { buildPageCode } = needsViewerPackages ? {} : await import('../../src/agent/browser_view/page_code.js');
const { buildBlockAssets } = needsViewerPackages ? {} : await import('../../src/agent/browser_view/block_assets.js');
const { smallClientJar } = needsViewerPackages ? {} : await import('../helpers/small_client.js');

/** The built worker, running: what it is sent, and what it answers once its timer has ticked. */
async function startWorker() {
    const { worker } = await buildPageCode();
    const answers = [], ticks = [];
    const self = {};
    const inside = vm.createContext({ self, console, postMessage: message => answers.push(message), setInterval: fn => ticks.push(fn) });
    vm.runInContext(worker, inside);
    // A browser makes a message anew inside the worker, so that its lists are lists there.
    const parseInside = vm.runInContext('JSON.parse', inside);
    const madeInside = message => (message.json ? { ...message, json: parseInside(JSON.stringify(message.json)) } : message);
    return { send: message => self.onmessage({ data: madeInside(message) }), mesh: () => { ticks.forEach(tick => tick()); return answers.splice(0); } };
}

/** A column with these blocks in it, [x, y, z, name], as it is sent. */
async function columnOf(blocks) {
    const registry = registryFactory(GAME_VERSION);
    const column = new (chunkFactory(registry))({ minY: -64, worldHeight: 384 });
    for (const [x, y, z, name] of blocks) column.setBlockStateId(new Vec3(x, y, z), registry.blocksByName[name].defaultState);
    const drawn = drawnWorldOf({ registry, world: { getColumnAt: async () => column, getBiome: () => 0 } });
    return { drawn, registry, chunk: (await drawn.getColumnAt(new Vec3(0, 0, 0))).toJson() };
}

const facesOf = answers => answers.filter(({ type }) => type === 'geometry').map(({ geometry }) => geometry.positions.length / 3 / 4);

test('the worker draws the blocks it is sent, below the old bottom of the world too', options, async () => {
    const worker = await startWorker();
    const { chunk, drawn, registry } = await columnOf([[4, -20, 4, 'stone'], [5, -20, 4, 'stone']]);
    worker.send({ type: 'version', version: 'any' });
    worker.send({ type: 'blockStates', json: (await buildBlockAssets(smallClientJar())).blocks });
    worker.send({ type: 'chunk', x: 0, z: 0, chunk });
    worker.send({ type: 'dirty', x: 0, y: -32, z: 0, value: true });
    assert.deepEqual(facesOf(worker.mesh()), [10], 'two cubes side by side, without the two faces between them');

    // One of the two is dug.
    worker.send({ type: 'blockUpdate', pos: { x: 5, y: -20, z: 4 }, stateId: drawn.blockOf(registry.blocksByName.air.defaultState) });
    worker.send({ type: 'dirty', x: 5, y: -20, z: 4, value: true });
    assert.deepEqual(facesOf(worker.mesh()), [6]);
});

test('a block with no model of its own is drawn, as the missing texture', options, async () => {
    const worker = await startWorker();
    worker.send({ type: 'version', version: 'any' });
    worker.send({ type: 'blockStates', json: (await buildBlockAssets(smallClientJar())).blocks });
    worker.send({ type: 'chunk', x: 0, z: 0, chunk: (await columnOf([[4, 4, 4, 'dirt']])).chunk });
    worker.send({ type: 'dirty', x: 0, y: 0, z: 0, value: true });
    assert.deepEqual(facesOf(worker.mesh()), [6]);
});

test('the page holds one three.js and no game data', options, async () => {
    const { page, worker } = await buildPageCode();
    assert.equal(page.match(/"?REVISION"?\s*=\s*"128"/g)?.length, 1);
    assert.ok(page.length < 3e6, `${page.length} bytes of page`);
    assert.ok(worker.length < 3e5, `${worker.length} bytes of worker`);
});
