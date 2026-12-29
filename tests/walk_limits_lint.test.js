// SPDX-License-Identifier: CC0-1.0
// Whoever gives the pathfinder movements for a walk of its own puts back the ones that were set (keepMovements in
// action_context.js). What walks next without setting any, collecting for one, is otherwise held to that walk's
// limits: after a leg of exploring it could dig nothing but leaves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..', 'src', 'agent');
const OTHERWISE = {
    'action_context.js': 'keepMovements itself, and the guard on a stopped action',
    'legs/fair_legs.js': 'hands the pathfinder the movements it has, to have it plan again',
    'fairplay/hungry_legs.js': 'the same, once the bot is too hungry for a jump on the route',
    'commands/tools/walk_to_coordinates.js': 'puts them back with the trip way, in a cleanup of its own',
};

test('every file that sets the pathfinder\'s movements keeps the ones that were set', () => {
    const files = readdirSync(root, { recursive: true }).map(file => file.split(path.sep).join('/')).filter(file => file.endsWith('.js'));
    const setting = files.filter(file => /pathfinder\.setMovements\(/.test(readFileSync(path.join(root, file), 'utf8')));
    assert.ok(setting.length > 5, 'the search finds them');
    assert.deepEqual(setting.filter(file => !(file in OTHERWISE) && !/= keepMovements\(bot\)/.test(readFileSync(path.join(root, file), 'utf8'))), []);
});
