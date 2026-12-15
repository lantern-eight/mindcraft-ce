// SPDX-License-Identifier: CC0-1.0
// Each Java live run makes a throwaway world folder; pruneTestWorlds clears away those of earlier runs, keeping
// the ones still young, and of the others only the results a script wrote there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { pruneTestWorlds } from './helpers/test_worlds.js';
import { tempDir } from './helpers/temp_dir.js';

const NOW = 1_800_000_000_000;
const HOUR = 60 * 60 * 1000;

function worlds(names) {
    const root = tempDir('test-worlds-');
    for (const [name, files = []] of names) {
        mkdirSync(path.join(root, name, 'world'), { recursive: true });
        for (const file of files) writeFileSync(path.join(root, name, file), '{}');
    }
    return root;
}

test('old test worlds go; a young one and other folders stay, and an old one keeps only a script\'s results', () => {
    const root = worlds([
        [`agent-verification-${NOW - 2 * HOUR}`],
        [`verification-${NOW - 3 * HOUR}`],
        [`agent-verification-${NOW - 4 * HOUR}-30010`],
        [`agent-verification-${NOW - 20 * 60 * 1000}-30020`],
        [`agent-verification-${NOW - 10 * 60 * 1000}`],
        [`agent-verification-${NOW - 5 * HOUR}`, ['replies.json', 'results.json']],
        [`agent-verification-${NOW - 6 * HOUR}`, ['agent-log.txt']],
        ['jar-cache'],
    ]);
    try {
        const cleared = pruneTestWorlds({ root, now: NOW, env: {} }).map(dir => path.basename(dir)).sort();
        assert.deepEqual(cleared, [`agent-verification-${NOW - 2 * HOUR}`, `agent-verification-${NOW - 4 * HOUR}-30010`, `verification-${NOW - 3 * HOUR}`,
            `agent-verification-${NOW - 5 * HOUR}`, `agent-verification-${NOW - 6 * HOUR}`].sort());
        assert.ok(!existsSync(path.join(root, `agent-verification-${NOW - 2 * HOUR}`)), 'an old world with nothing a script wrote is removed');
        assert.ok(existsSync(path.join(root, `agent-verification-${NOW - 20 * 60 * 1000}-30020`)), 'a young one named with its port');
        assert.ok(existsSync(path.join(root, `agent-verification-${NOW - 10 * 60 * 1000}`)), 'a run that may still be going');
        assert.deepEqual(readdirSync(path.join(root, `agent-verification-${NOW - 5 * HOUR}`)).sort(), ['replies.json', 'results.json'], 'a script\'s results stay, the world goes');
        assert.deepEqual(readdirSync(path.join(root, `agent-verification-${NOW - 6 * HOUR}`)), ['agent-log.txt'], 'and an agent\'s log');
        assert.deepEqual(pruneTestWorlds({ root, now: NOW, env: {} }), [], 'cleared once, and left alone after');
        assert.ok(existsSync(path.join(root, 'jar-cache')), 'the shared jar cache');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('MC_TEST_KEEP_WORLDS=1 keeps every world, and a missing folder is no error', () => {
    const root = worlds([[`agent-verification-${NOW - 2 * HOUR}`]]);
    try {
        assert.deepEqual(pruneTestWorlds({ root, now: NOW, env: { MC_TEST_KEEP_WORLDS: '1' } }), []);
        assert.ok(existsSync(path.join(root, `agent-verification-${NOW - 2 * HOUR}`)));
        assert.deepEqual(pruneTestWorlds({ root: path.join(root, 'nowhere'), now: NOW, env: {} }), []);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
