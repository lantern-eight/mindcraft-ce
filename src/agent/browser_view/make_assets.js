// SPDX-License-Identifier: CC0-1.0
// Makes the assets of one game version, as a program of its own (assets.js starts it): it takes a second or two of
// work without a pause, which would hold up a bot that did it itself.
//   node src/agent/browser_view/make_assets.js <version> <folder>
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildBlockAssets } from './block_assets.js';
import { fetchClientJar } from './client_jar.js';

/**
 * Puts the atlas and the block models of a version in a folder, laid out as prismarine-viewer's `public/` is, since
 * its renderer asks for them by those paths. The folder appears whole or not at all.
 * @param {string} version - a Java Edition version
 * @param {string} folder
 * @param {object} [options] - for fetchClientJar
 */
export async function makeAssets(version, folder, options) {
    const { atlas, blocks } = await buildBlockAssets(await fetchClientJar(version, options));
    await mkdir(path.dirname(folder), { recursive: true });
    const making = await mkdtemp(`${folder}-`);
    try {
        for (const [kind, name, content] of [['textures', `${version}.png`, atlas], ['blocksStates', `${version}.json`, JSON.stringify(blocks)]]) {
            await mkdir(path.join(making, kind));
            await writeFile(path.join(making, kind, name), content);
        }
        await rename(making, folder).catch(error => {
            // Another agent finished first: its set is as good.
            if (error.code !== 'ENOTEMPTY' && error.code !== 'EEXIST' && error.code !== 'EPERM') throw error;
        });
    } finally {
        await rm(making, { recursive: true, force: true });
    }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const [version, folder] = process.argv.slice(2);
    await makeAssets(version, folder).catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
