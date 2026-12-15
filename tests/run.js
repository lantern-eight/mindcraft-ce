// SPDX-License-Identifier: CC0-1.0
// Runs the unit tests (`npm test`), with a temp folder of the run's own.
//
// Tests make folders under the system's temp folder. Each removes its own when its process ends
// (tests/helpers/temp_dir.js); here every test file also runs with TMPDIR pointing at one folder made for this
// run, which is removed when the run ends, however it ends, with whatever a test that was killed left in it. Arguments
// are passed on to `node --test`: `npm test -- --test-name-pattern=...`, or the test files to run instead of all.
//
// The tests are found in `tests/` and every folder under it: the tests of this fork's modules are in a folder named
// for the module (`tests/fairplay/` for `src/agent/fairplay/`), and the rest sit in `tests/` itself.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const passed = process.argv.slice(2);
const files = passed.some(arg => !arg.startsWith('-')) ? [] : ['tests/**/*.test.js'];
const temp = mkdtempSync(path.join(tmpdir(), 'mindcraft-tests-'));
const clear = () => rmSync(temp, { recursive: true, force: true });

const run = spawn(process.execPath, ['--test', ...passed, ...files], { stdio: 'inherit', env: { ...process.env, TMPDIR: temp } });
// A stop asked of this process is passed on, so the tests end before their folder goes.
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => run.kill(signal));
run.on('exit', (code, signal) => { clear(); process.exit(code ?? (signal ? 1 : 0)); });
process.on('exit', clear);
