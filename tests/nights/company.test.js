// SPDX-License-Identifier: CC0-1.0
// Who keeps the night from being skipped, told by name as far as a player could know it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCompany } from '../../src/agent/nights/company.js';

test('with one other in the world it is that one', () => {
    assert.equal(createCompany({ names: () => ['Tess'] }).whoIsUp(), 'Not in bed: Tess.');
    assert.equal(createCompany({ names: () => [] }).whoIsUp(), 'Somebody is not.');
});

test('the game counts the sleepers, and a name is left out once it is seen in bed', () => {
    const company = createCompany({ names: () => ['Tess', 'Bram', 'Juno'] });
    assert.equal(company.whoIsUp(), 'Not in bed, as far as you know: Tess, Bram, Juno.');
    company.counted({ asleep: 2, of: 4 });
    assert.equal(company.whoIsUp(), 'Not in bed: 2 of Tess, Bram, Juno.');
    company.seen('Bram', true);
    assert.equal(company.whoIsUp(), 'Not in bed: Tess, Juno.');
    company.seen('Bram', false);
    company.counted({ asleep: 1, of: 4 });
    assert.equal(company.whoIsUp(), 'Not in bed: Tess, Bram, Juno.');
    company.forget();
    assert.equal(company.whoIsUp(), 'Not in bed, as far as you know: Tess, Bram, Juno.');
});
