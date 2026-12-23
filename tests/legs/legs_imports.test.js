// SPDX-License-Identifier: CC0-1.0
// Keeps route planning apart from fair play: the legs may import their own files, the edition seam, and
// the step prices and the list of what is no ground beside Mindcraft-CE's skills. The perception they plan from is handed to them. And outside fair
// play's own folder, only the files listed here may import from it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { localImportsOf } from '../helpers/local_imports.js';

const LEGS = 'src/agent/legs';
const LEGS_MAY_IMPORT = ['src/agent/legs/', 'src/agent/edition/', 'src/agent/library/place_costs.js', 'src/agent/library/no_ground.js'];

// The files outside fair play that import from it, each with its reason.
const IMPORTS_FAIR_PLAY = {
    'src/agent/agent.js': 'Turns fair play on for the agent (core hook).',
    'src/agent/reflexes/gaze.js': 'Asks for the bot\'s fair-play handle, for the endermen its perception has in sight.',
    'src/agent/reflexes/creeper_reflex.js': 'Asks for the bot\'s fair-play handle, to tell whether a spot is in view.',
    'src/agent/vision/vision_settings.js': 'Asks fair play\'s rules whether native vision\'s camera shows more than the bot may see (core hook 59).',
    'src/agent/commands/index.js': 'Asks fair play\'s rules whether the camera\'s commands show more than the bot may see (core hook 60).',
    'src/agent/memory/install.js': 'Records under fair play\'s rules of sight when it is on, so that fair play can see with memory\'s eyes.',
};

function* sourceFiles(dir) {
    for (const name of readdirSync(dir)) {
        const file = path.posix.join(dir, name);
        if (statSync(file).isDirectory()) yield* sourceFiles(file);
        else if (file.endsWith('.js')) yield file;
    }
}

test('the legs import only their own files, the edition seam, the step prices and the list of what is no ground', () => {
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
