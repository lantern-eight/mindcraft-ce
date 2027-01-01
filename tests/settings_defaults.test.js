// SPDX-License-Identifier: CC0-1.0
// What settings.js ships with is what an agent made through the MindServer gets by default, for the settings that
// decide how the bot plays. settings.js is also where people set up their own bot, so this is checked only while
// the file is as it was committed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import settings from '../settings.js';

const spec = JSON.parse(readFileSync(new URL('../src/mindcraft/public/settings_spec.json', import.meta.url), 'utf8'));
// 1 means it differs. Without Git, or a commit to compare with, it is taken for the shipped one.
const changed = spawnSync('git', ['diff', '--quiet', 'HEAD', '--', 'settings.js'], { cwd: new URL('..', import.meta.url), stdio: 'ignore' }).status === 1;

const SAME = [
    'minecraft_edition', 'fair_play', 'fair_play_custom', 'good_neighbor', 'world_memory', 'chest_sorting', 'store_and_fetch', 'share_chests', 'stash_valuables', 'stash_limits',
    'threat_reflexes', 'smelting', 'explore', 'find_players', 'player_looks', 'hand_overs', 'farming', 'build_plans', 'stuck_recovery', 'tool_care', 'trips', 'owner_notes', 'agent_mode', 'addressing', 'people', 'diary', 'goal_keeping', 'shared_projects', 'brain_lookups', 'past_talk', 'situation', 'notes_per_call', 'wishes', 'quick_actions', 'bag_changes', 'safety_back', 'defend_friends', 'failure_log', 'run_log', 'short_tool_list', 'death_recovery', 'nights', 'sleep_by_itself', 'corridors', 'corridors_custom',
    'prompt_caching', 'training', 'andy_data_sharing', 'restrict_to_inventory', 'allow_insecure_coding',
];

test('settings.js ships with the defaults the MindServer gives', { skip: changed && 'settings.js here is set up for a bot of its own' }, () => {
    for (const key of SAME) {
        assert.ok(spec[key], `${key} is missing from settings_spec.json`);
        assert.deepEqual(settings[key], spec[key].default, `${key} has another default in settings.js`);
    }
    // left to the edition, which minecraft_edition then switches alone
    assert.equal(settings.minecraft_version, null);
    assert.equal(settings.port, null);
});
