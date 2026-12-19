// SPDX-License-Identifier: CC0-1.0
// `server_data/` (the live tests' servers, rounds and caches) and `training/` (the training traces) are made on
// each computer and kept there, never committed. Git removes an ignored folder without asking when a checkout
// needs its path for a tracked file, so nothing may be tracked at those paths, a link included. No tracked file
// is a link at all: one made on one computer points at a place that only exists there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const listed = spawnSync('git', ['ls-files', '-s', '-z'], { cwd: root, encoding: 'utf8' });
const notACheckout = listed.status !== 0 ? 'not a git checkout' : false;
// Each entry is "<mode> <object> <stage>\t<path>".
const tracked = notACheckout ? [] : listed.stdout.split('\0').filter(Boolean).map(entry => {
    const [meta, path] = entry.split('\t');
    return { mode: meta.split(' ')[0], path };
});

test('nothing is tracked in or as server_data or training', { skip: notACheckout }, () => {
    const kept = tracked.map(entry => entry.path).filter(path => /^(server_data|training)(\/|$)/.test(path));
    assert.deepEqual(kept, []);
});

test('no tracked file is a link', { skip: notACheckout }, () => {
    assert.deepEqual(tracked.filter(entry => entry.mode === '120000').map(entry => entry.path), []);
});

test('git ignores server_data and training whether each is a folder or a link', { skip: notACheckout }, () => {
    // check-ignore without a trailing slash asks about the name itself, as git does for a link
    const checked = spawnSync('git', ['check-ignore', '--no-index', 'server_data', 'training'], { cwd: root, encoding: 'utf8' });
    assert.deepEqual(checked.stdout.split('\n').filter(Boolean).sort(), ['server_data', 'training']);
});
