// SPDX-License-Identifier: CC0-1.0
// Keeps world memory a module that stands by itself, both ways.
//
// Memory imports its own files, what it is built on (perception, the edition seam, the per-world scope, the
// framework, and the pipelines of the body and of the action layer) and Mindcraft-CE's own files it plugs into, and nothing else of this fork: what it uses of other
// modules it asks at slots of its own (memory/points.js). Code outside it uses it only through its public
// files, so that the rest of the folder can change without breaking anyone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { localImportsOf } from '../helpers/local_imports.js';

const DIR = 'src/agent/memory/';

// What memory is built on, by folder.
const BUILT_ON = ['src/agent/memory/', 'src/agent/perception/', 'src/agent/edition/', 'src/agent/scope/', 'src/agent/framework/', 'src/agent/body/', 'src/agent/action/', 'src/agent/turn/',
    // What the skills ask of the modules, where memory answers for travel; and a helper the modules share: how the
    // trip in flight may go.
    'src/agent/library/points.js', 'src/agent/library/trip_way.js',
    // The registry its commands go in.
    'src/agent/commands/points.js'];
// Mindcraft-CE's own files it plugs into: the settings, the command list, Cartography's commands and chunk feed,
// the skills, the action context, and the game data.
const CE_FILES = ['src/agent/settings.js', 'src/agent/commands/index.js', 'src/agent/commands/topography.js',
    'src/agent/topography/feed.js', 'src/agent/library/skills.js', 'src/agent/action_context.js', 'src/utils/mcdata.js'];
// What code outside memory may import of it.
const PUBLIC = ['src/agent/memory/index.js', 'src/agent/memory/points.js', 'src/agent/memory/kinds.js', 'src/agent/memory/block_state.js'];

/** Every JavaScript file under a folder, as paths from the repository's root. */
function sourcesUnder(dir) {
    return readdirSync(dir, { recursive: true }).filter(name => name.endsWith('.js')).map(name => path.posix.join(dir, name.split(path.sep).join('/')));
}

test('world memory imports only its own files, what it is built on, and Mindcraft-CE\'s files it plugs into', () => {
    const strays = [];
    for (const file of sourcesUnder(DIR))
        for (const target of localImportsOf(file))
            if (!BUILT_ON.some(prefix => target.startsWith(prefix)) && !CE_FILES.includes(target)) strays.push(`${file} imports ${target}`);
    assert.deepEqual(strays, [], 'have memory ask for what it needs at a slot (memory/points.js) instead of importing it:\n' + strays.join('\n'));
});

test('code outside world memory imports only its public files', () => {
    const strays = [];
    for (const file of sourcesUnder('src')) {
        if (file.startsWith(DIR)) continue;
        for (const target of localImportsOf(file))
            if (target.startsWith(DIR) && !PUBLIC.includes(target)) strays.push(`${file} imports ${target}`);
    }
    assert.deepEqual(strays, [], 'export it from memory/index.js and import it from there:\n' + strays.join('\n'));
});

test('the public files that only know about blocks import nothing that runs', () => {
    for (const file of ['src/agent/memory/kinds.js', 'src/agent/memory/block_state.js'])
        for (const target of localImportsOf(file))
            assert.ok(target.startsWith('src/agent/edition/'), `${file} imports ${target}: code memory loads imports this file too`);
});
