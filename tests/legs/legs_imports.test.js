// SPDX-License-Identifier: CC0-1.0
// Keeps route planning apart from fair play: the legs may import their own files, the edition seam, the body's
// pipelines, and beside Mindcraft-CE's skills what a route search asks, what is no ground and how icicles fall. The
// perception they plan from is handed to them. And outside fair play's own folder, only the files listed here may
// import from it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { localImportsOf } from '../helpers/local_imports.js';

const LEGS = 'src/agent/legs';
const LEGS_MAY_IMPORT = ['src/agent/legs/', 'src/agent/edition/', 'src/agent/body/', 'src/agent/framework/', 'src/agent/library/route_search.js', 'src/agent/library/no_ground.js', 'src/agent/library/icicle_falls.js',
    'src/agent/library/natural_blocks.js',
    // The stock walk, loaded when a long walk is made in stretches and was handed no other.
    'src/agent/library/skills.js'];

// The files outside fair play that import from it, each with its reason.
const IMPORTS_FAIR_PLAY = {
    'src/agent/modules.js': 'Lists fair play among the agent\'s modules.',
    'src/agent/vision/vision_settings.js': 'Asks fair play\'s rules whether native vision\'s camera shows more than the bot may see (core hook 59).',
    'src/agent/vision/index.js': 'Leaves the camera off while fair play\'s rules say its pictures show more than the bot may see (core hook 60).',
};

function* sourceFiles(dir) {
    for (const name of readdirSync(dir)) {
        const file = path.posix.join(dir, name);
        if (statSync(file).isDirectory()) yield* sourceFiles(file);
        else if (file.endsWith('.js')) yield file;
    }
}

test('the legs import only their own files, the edition seam, the body\'s pipelines, and the listed files beside the skills', () => {
    const strays = [];
    for (const file of sourceFiles(LEGS))
        for (const target of localImportsOf(file))
            if (!LEGS_MAY_IMPORT.some(prefix => target.startsWith(prefix))) strays.push(`${file} imports ${target}`);
    assert.deepEqual(strays, [], strays.join('\n'));
});

test('outside its own folder, only the listed files import fair play', () => {
    const importers = new Set();
    for (const file of sourceFiles('src')) {
        if (file.startsWith('src/agent/fairplay/')) continue;
        if (localImportsOf(file).some(target => target.startsWith('src/agent/fairplay/'))) importers.add(file);
    }
    const unlisted = [...importers].filter(file => !(file in IMPORTS_FAIR_PLAY));
    assert.deepEqual(unlisted, [], 'build on perception or the legs instead, or list the file with its reason:\n' + unlisted.join('\n'));
    assert.deepEqual(Object.keys(IMPORTS_FAIR_PLAY).filter(file => !importers.has(file)), [], 'these no longer import fair play; remove them');
});
