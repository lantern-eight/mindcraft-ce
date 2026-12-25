// SPDX-License-Identifier: CC0-1.0
// A fleet round (tests/live/fleet.js) with a machine that doesn't answer: it is left out, said so, and taken on once
// it is back. Played with a stand-in for ssh, which runs what it is given on this computer unless the machine is down.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { neverBegan } from './helpers/fleet_plan.js';
import { tempDir } from './helpers/temp_dir.js';

const FLEET = path.resolve('tests/live/fleet.js');
const SILENT = 'ssh: connect to host far port 22: Connection timed out';

/** A checkout with one scene that passes after `seconds`, and a fleet of the machine here and one reached over ssh. */
function setup({ seconds = 0, only = ['near', 'far'], nearRuns = 90 } = {}) {
    const dir = tempDir('fleet-absent-'), id = path.basename(dir);
    mkdirSync(path.join(dir, 'tests/live'), { recursive: true });
    mkdirSync(path.join(dir, 'bin'));
    writeFileSync(path.join(dir, 'tests/live/pit_scenarios.js'), `setTimeout(() => console.log(JSON.stringify({ status: 'passed' })), ${seconds * 1000});`);
    writeFileSync(path.join(dir, 'package.json'), '{ "type": "module" }');
    const down = path.join(dir, 'down'), log = path.join(dir, 'ssh.log');
    writeFileSync(path.join(dir, 'bin/ssh'), `#!/bin/bash\necho "$*" >> '${log}'\nif [ -e '${down}' ]; then echo '${SILENT}' >&2; exit 255; fi\nexec bash -s\n`);
    // Nothing else runs on either machine: a round asks ps, and would count the real scenes going on this computer.
    writeFileSync(path.join(dir, 'bin/ps'), '#!/bin/bash\n');
    for (const name of ['ssh', 'ps']) chmodSync(path.join(dir, 'bin', name), 0o755);
    // Many slots and no wait between starts. The two are one computer, so a slot can be the other's.
    const java = { slots: 90, dir }, machine = { path: path.dirname(process.execPath), stagger: 0, java };
    const machines = [{ ...machine, name: `near-${id}`, local: true, maxRuns: nearRuns }, { ...machine, name: `far-${id}`, ssh: 'far' }].filter(({ name }) => only.includes(name.split('-')[0]));
    writeFileSync(path.join(dir, 'fleet.json'), JSON.stringify({ machines }));
    const round = async (args, onLine = () => {}) => {
        const child = spawn(process.execPath, [FLEET, '--no-sync', '--name=r', ...args], { cwd: dir, env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, MC_TEST_FLEET_SLOTS: dir } });
        let out = '';
        for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { out += data; onLine(out); });
        const code = await new Promise(resolve => { child.on('close', resolve); });
        const file = path.join(dir, 'server_data/fleet-rounds/r/r.json');
        return { code, out, runs: existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).sceneRuns : [] };
    };
    return { round, near: `near-${id}`, far: `far-${id}`, takeDown: () => writeFileSync(down, ''), bringBack: () => rmSync(down), ssh: () => readFileSync(log, 'utf8') };
}

test('a machine that does not answer is left out by name, and the round runs on the others', async () => {
    const { round, near, far, takeDown, ssh } = setup();
    takeDown();
    const { code, out, runs } = await round(['--scene=java:pit_scenarios:2']);
    assert.equal(code, 0, out);
    assert.match(out, new RegExp(`${far} doesn't answer.*left out.*Connection timed out`));
    assert.deepEqual(runs.map(run => [run.machine, run.passed]), [[near, true], [near, true]]);
    assert.match(ssh(), /ConnectTimeout=10/);
});

test('with no machine left the round says so and fails', async () => {
    const { round, takeDown } = setup({ only: ['far'] });
    takeDown();
    const { code, out } = await round(['--scene=java:pit_scenarios:1']);
    assert.notEqual(code, 0);
    assert.match(out, /No machine answers/);
});

test('a machine that comes back during the round is taken on', async () => {
    const { round, far, takeDown, bringBack } = setup({ seconds: 2, nearRuns: 1 });
    takeDown();
    let back = false;
    const { code, out, runs } = await round(['--scene=java:pit_scenarios:6', '--look-again=1'], said => {
        if (!back && said.includes('left out')) { back = true; bringBack(); }
    });
    assert.equal(code, 0, out);
    assert.match(out, new RegExp(`${far} is back`));
    assert.ok(runs.some(run => run.machine === far), out);
    assert.deepEqual(runs.map(run => run.passed), Array(6).fill(true));
});

test('a run whose machine could not be reached never began, however long ssh took to say so', () => {
    assert.equal(neverBegan({ code: 255, out: SILENT, ms: 130000 }), true);
    assert.equal(neverBegan({ code: 255, out: '', ms: 4000 }), true, 'ssh failed at once and said nothing');
    assert.equal(neverBegan({ code: 255, out: 'client_loop: send disconnect: Broken pipe', ms: 300000 }), false, 'lost halfway');
    assert.equal(neverBegan({ code: 255, out: 'exit 255\n', ms: 4000 }), false, 'the script ran, and ended with that code');
    assert.equal(neverBegan({ code: 1, out: SILENT, ms: 1000 }), false);
});

test('runs go to the other machines when one stops answering in the middle of a round, down to the last run', async () => {
    const { round, near, takeDown } = setup({ seconds: 2 });
    let gone = false;
    const { code, out, runs } = await round(['--scene=java:pit_scenarios:4', '--look-again=1'], said => {
        if (!gone && said.includes('over 180 slots')) { gone = true; takeDown(); }
    });
    assert.equal(code, 0, out);
    assert.equal(runs.length, 4);
    assert.ok(runs.every(run => run.passed));
    assert.ok(runs.every(run => run.machine === near), out);
    assert.match(out, /couldn't reach/);
});
