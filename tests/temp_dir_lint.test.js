// SPDX-License-Identifier: CC0-1.0
// Keeps tests and live scripts from leaving temp folders behind.
//
// A folder made with `mkdtemp` stays until something removes it. Tests make theirs with `tempDir`
// (tests/helpers/temp_dir.js), which removes each when the process ends. This test reads the test sources and
// fails when one makes a temp folder itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const ROOT = 'tests';
// The helper itself, and the runner, which makes and removes the folder every test file's temp folders go in.
const OWN = ['tests/helpers/temp_dir.js', 'tests/run.js', 'tests/temp_dir_lint.test.js'];
// Files Mindcraft-CE has too, kept as it has them so its changes to them merge cleanly.
const SHARED = [
    'tests/agent_lifecycle.test.js', 'tests/andy_anonymous_limits.test.js', 'tests/brain_supervision.test.js',
    'tests/conversing_prompt_order.test.js', 'tests/decisions_usage.test.js', 'tests/native_vision.test.js',
    'tests/prompt_caching.test.js', 'tests/prompt_caching_text.test.js', 'tests/prompter_compatibility.test.js',
    'tests/prompt_restoration.test.js', 'tests/screenshot_retention.test.js', 'tests/tool_docs_once.test.js',
    'tests/per_turn_state.test.js', 'tests/perception/perception_service.test.js', 'tests/patch_validation.test.js',
    'tests/history_background_compaction.test.js', 'tests/history_compaction_fixes.test.js',
    'tests/history_lost_memory.test.js', 'tests/history_memory_settings.test.js', 'tests/claude_code.test.js', 'tests/memory_summary_failure.test.js',
    'tests/prompter_coder_fixes.test.js', 'tests/agent_settings_fresh.test.js', 'tests/bot_history_memory.test.js',
    'tests/firehose_search_bounded.test.js', 'tests/history_timestamps.test.js', 'tests/mindserver_agent_control.test.js',
    'tests/mindserver_auth.test.js', 'tests/mindserver_hardening.test.js', 'tests/mindserver_review_fixes.test.js',
    'tests/mindserver_run_command_timeout.test.js', 'tests/mindserver_sessions.test.js',
    'tests/mindserver_untrusted_payloads.test.js', 'tests/session_folder_edges.test.js', 'tests/session_name_case.test.js',
    'tests/sessions_firehose_hardening.test.js', 'tests/sessions_set_aside_kept.test.js',
    'tests/session_sync_while_writing.test.js',
    'tests/live/agent_scenarios.js', 'tests/live/fairplay_scenarios.js', 'tests/live/narration_scenarios.js',
    'tests/live/prompt_cache_check.js',
];

function sources(dir) {
    return readdirSync(dir).flatMap(name => {
        const file = path.join(dir, name);
        if (statSync(file).isDirectory()) return name === 'node_modules' ? [] : sources(file);
        return file.endsWith('.js') || file.endsWith('.mjs') ? [file.split(path.sep).join('/')] : [];
    });
}

test('no test or live script makes a temp folder itself: tempDir removes its own', () => {
    const skipped = new Set([...OWN, ...SHARED]);
    const found = sources(ROOT).filter(file => !skipped.has(file))
        .flatMap(file => readFileSync(file, 'utf8').split('\n')
            .map((line, i) => (/\bmkdtemp(Sync)?\(/.test(line) ? `${file}:${i + 1}` : null)).filter(Boolean));
    assert.deepEqual(found, [], 'use tempDir from tests/helpers/temp_dir.js instead of mkdtemp');
});
