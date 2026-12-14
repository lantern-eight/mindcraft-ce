// SPDX-License-Identifier: CC0-1.0
// A temp folder from tests/helpers/temp_dir.js is removed when its process is ended by a signal, as when it exits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const helper = pathToFileURL(path.resolve('tests/helpers/temp_dir.js')).href;

/** Runs a script that makes a temp folder and prints it, sends it a signal, and gives what came of it. */
function endBySignal(signal, ownHandler = '') {
    const script = `import { tempDir } from '${helper}'; ${ownHandler} console.log(tempDir('signal-')); setInterval(() => {}, 1000);`;
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
    return new Promise((resolve, reject) => {
        let dir = '';
        child.stdout.on('data', chunk => {
            dir += chunk;
            if (dir.endsWith('\n')) { assert.ok(existsSync(dir.trim()), 'the folder is there while the script runs'); child.kill(signal); }
        });
        child.on('error', reject);
        child.on('exit', (code, endedBy) => resolve({ dir: dir.trim(), code, endedBy }));
    });
}

test('a script ended by Ctrl-C or a kill leaves no temp folder, and is ended by that signal', async () => {
    for (const signal of ['SIGINT', 'SIGTERM']) {
        const { dir, endedBy } = await endBySignal(signal);
        assert.equal(endedBy, signal);
        assert.equal(existsSync(dir), false, `${signal}: the folder is gone`);
    }
});

test('a script that answers the signal itself finishes its way, and the folder goes when it exits', async () => {
    const { dir, code } = await endBySignal('SIGINT', "process.on('SIGINT', () => setTimeout(() => process.exit(3), 50));");
    assert.equal(code, 3, 'its own handler ended it');
    assert.equal(existsSync(dir), false);
});
