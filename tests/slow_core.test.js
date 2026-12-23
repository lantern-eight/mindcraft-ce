// SPDX-License-Identifier: CC0-1.0
// Holding a fleet run to one core (tests/helpers/slow_core.js): what --slow asks for, and the shell lines themselves,
// run here where the system can hold a program to a core.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { slowAsked, takeCore, countCores, LET_GO, SLOW_HOGS } from './helpers/slow_core.js';
import { tempDir } from './helpers/temp_dir.js';

const cores = Number(/^cores (\d+)$/m.exec(spawnSync('bash', ['-c', countCores], { encoding: 'utf8' }).stdout ?? '')?.[1] ?? 0);
const skip = cores >= 1 ? false : 'this system has no core to hold a program to';

test('--slow asks for two busy programs, --slow=4 for four, and nothing for none', () => {
    assert.equal(slowAsked(['--slow']), SLOW_HOGS);
    assert.equal(slowAsked(['--slow=4']), 4);
    assert.equal(slowAsked(['--suite=java']), 0);
    for (const wrong of ['--slow=0', '--slow=half', '--slow=']) assert.throws(() => slowAsked([wrong]), /--slow= takes/);
});

/** A script on a core of its own, held until its input ends: what it said, and a way to end it. */
async function held(t, locks, hogs = 1) {
    const child = spawn('bash', ['-c', [`trap '${LET_GO}' EXIT`, 'set -u', ...takeCore(hogs, { busy: 'echo busy; exit 75', locks }),
        'echo "$core $BEDROCK_TEST_CPUS $(taskset -cp $$ | sed "s/.*: //") $hogs"', 'read -r _'].join('\n')], { stdio: ['pipe', 'pipe', 'inherit'] });
    t.after(() => child.kill('SIGKILL')); // a test that failed leaves nothing busy
    child.stdin.on('error', () => {}); // one that found no core has ended already
    const said = await new Promise(resolve => child.stdout.once('data', data => resolve(String(data).trim())));
    const ended = new Promise(resolve => child.once('close', resolve));
    return { said, end: () => { child.stdin.end('\n'); return ended; }, kill: () => { child.kill('SIGKILL'); return ended; } };
}
const running = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('a slow run is alone on its core with its busy programs, and leaves neither behind', { skip }, async t => {
    const locks = path.join(tempDir('slow-core-'), 'core-');
    const run = await held(t, locks, 2);
    const [core, server, pinned, ...hogs] = run.said.split(/\s+/);
    assert.equal(server, core, 'the Bedrock server is told the same core');
    assert.equal(pinned, core, 'the script is held to it, and so is all it starts');
    assert.equal(hogs.length, 2);
    assert.ok(hogs.every(pid => running(Number(pid))), 'the busy programs run');
    assert.notEqual(core, '0', 'the first core is left to the machine');
    await run.end();
    assert.deepEqual(readdirSync(path.dirname(locks)), [], 'the core is let go');
    // They were told to end; on a busy machine that takes them a moment.
    for (let i = 0; i < 100 && hogs.some(pid => running(Number(pid))); i++) await new Promise(resolve => setTimeout(resolve, 50));
    assert.ok(!hogs.some(pid => running(Number(pid))), 'and the busy programs have ended');
});

test('with every core taken a slow run waits its turn; one whose script was killed is taken over', { skip }, async t => {
    const locks = path.join(tempDir('slow-core-'), 'core-');
    const runs = [];
    for (let n = 0; n < cores; n++) runs.push(await held(t, locks));
    assert.equal(new Set(runs.map(run => run.said.split(' ')[0])).size, cores, 'each on a core of its own');
    const late = await held(t, locks);
    assert.equal(late.said, 'busy');
    await late.end();
    const lost = runs.pop(), core = lost.said.split(' ')[0];
    await lost.kill();
    assert.ok(readdirSync(path.dirname(locks)).includes(`core-${core}`), 'its lock is still there');
    const next = await held(t, locks);
    assert.equal(next.said.split(' ')[0], core);
    await Promise.all([...runs, next].map(run => run.end()));
});
