// SPDX-License-Identifier: CC0-1.0
// Which release a route round or the perception bench is compared with, and when --record is refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { baselineOf, isReleased, recordRefusal } from './helpers/release_baseline.js';
import { lastRecorded } from './helpers/route_results.js';
import { tempDir } from './helpers/temp_dir.js';

const records = [{ release: '1.0.0' }, { release: '1.1.0' }, { release: '1.2.0' }];

test('a working branch on a release compares with that release; the release being made, with the one before', () => {
    assert.equal(baselineOf(records, '1.2.0', { released: true }).release, '1.2.0', 'built on 1.2.0');
    assert.equal(baselineOf(records, '1.2.0', { released: false }).release, '1.1.0', 'making 1.2.0, recorded already');
    assert.equal(baselineOf(records, '1.3.0', { released: false }).release, '1.2.0', 'making 1.3.0');
    assert.equal(baselineOf(records.slice(0, 2), '1.2.0', { released: true }).release, '1.1.0', '1.2.0 kept no record');
    assert.equal(baselineOf([], '1.0.0', { released: false }), null);
});

test('the first plain version is compared with the last two-part one', () => {
    const mixed = [{ release: '1.54.0-bedrock.1.57.0' }, { release: '1.54.2-bedrock.1.57.2' }];
    assert.equal(baselineOf(mixed, '2.0.0', { released: false }).release, '1.54.2-bedrock.1.57.2', 'making 2.0.0');
    assert.equal(baselineOf([...mixed, { release: '2.0.0' }], '2.0.0', { released: true }).release, '2.0.0', 'built on 2.0.0');
    assert.equal(baselineOf([...mixed, { release: '2.0.0' }], '2.1.0', { released: false }).release, '2.0.0', 'making 2.1.0');
});

test('route records are picked the same way, within the round\'s view', () => {
    const releases = [{ release: '1.0.0', view: 'narrow' }, { release: '1.1.0', view: 'narrow' }, { release: '1.1.0', view: 'all' }];
    assert.equal(lastRecorded(releases, { release: '1.1.0', view: 'narrow', released: true }), releases[1]);
    assert.equal(lastRecorded(releases, { release: '1.1.0', view: 'narrow' }), releases[0], 'while 1.1.0 is being made');
    assert.equal(lastRecorded(releases, { release: '1.0.0', view: 'all', released: true }), releases[2], 'the last of that view');
});

test('a version is released once its tag is on the branch, and only then is --record refused', () => {
    const dir = tempDir('release-baseline-');
    const git = (...args) => execFileSync('git', ['-c', 'tag.gpgSign=false', '-c', 'commit.gpgSign=false', ...args], { cwd: dir, stdio: 'ignore',
        env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
    git('init', '-q');
    const commit = text => { writeFileSync(path.join(dir, 'f'), text); git('add', 'f'); git('commit', '-q', '-m', text); };
    commit('release 1.0.0');
    assert.equal(isReleased('1.0.0', { cwd: dir }), false, 'the release commit itself, before its tag');
    git('tag', 'v1.0.0');
    commit('work after it');
    assert.equal(isReleased('1.0.0', { cwd: dir }), true);
    assert.equal(isReleased('1.1.0', { cwd: dir }), false, 'no tag yet');
    assert.match(recordRefusal('1.0.0', { released: true }), /already released/);
    assert.equal(recordRefusal('1.1.0', { released: false }), null);
    assert.equal(isReleased('1.0.0', { cwd: tmpdir() }), false, 'no repository: not known to be released');
});
