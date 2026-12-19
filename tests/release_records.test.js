// SPDX-License-Identifier: CC0-1.0
// Release measurements kept a file per release (tests/helpers/release_records.js): read back in release order,
// and a record kept again for its release replaces the one it is the same as.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { compareReleases, keepRecord, readRecords } from './helpers/release_records.js';
import { tempDir } from './helpers/temp_dir.js';

test('releases are ordered by their numbers, not their names: 1.9 before 1.10', () => {
    const names = ['1.10.0-bedrock.1.11.0', '1.9.0-bedrock.1.10.1', '1.9.0-bedrock.1.10.0', '1.52.2-bedrock.1.55.0', '1.52.2-bedrock.1.54.2'];
    assert.deepEqual([...names].sort(compareReleases),
        ['1.9.0-bedrock.1.10.0', '1.9.0-bedrock.1.10.1', '1.10.0-bedrock.1.11.0', '1.52.2-bedrock.1.54.2', '1.52.2-bedrock.1.55.0']);
});

test('each release is a file named after it, read back oldest first', () => {
    const dir = path.join(tempDir('release-records-'), 'records');
    assert.deepEqual(readRecords(dir), [], 'no folder yet: nothing recorded');
    keepRecord(dir, { release: '1.10.0', view: 'narrow' }, () => false);
    keepRecord(dir, { release: '1.9.0', view: 'narrow' }, () => false);
    assert.deepEqual(readdirSync(dir).sort(), ['1.10.0.json', '1.9.0.json']);
    assert.deepEqual(readRecords(dir).map(r => r.release), ['1.9.0', '1.10.0']);
});

test('a release keeps several records, and one kept again replaces only the one it is', () => {
    const dir = tempDir('release-records-');
    const same = record => kept => kept.view === record.view;
    for (const record of [{ release: '2.0.0', view: 'narrow', n: 1 }, { release: '2.0.0', view: 'all', n: 1 }, { release: '2.0.0', view: 'narrow', n: 2 }]) {
        keepRecord(dir, record, same(record));
    }
    assert.deepEqual(readRecords(dir), [{ release: '2.0.0', view: 'all', n: 1 }, { release: '2.0.0', view: 'narrow', n: 2 }]);
});
