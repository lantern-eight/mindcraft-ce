// SPDX-License-Identifier: CC0-1.0
// Starts and stops Cartography for Mindcraft, the map program Mindcraft-CE's cartography client talks to
// (https://github.com/milkucha/cartography-service, MIT, by milkucha), for the live scripts that compare
// travel with and without it. It is a separate Python program, not part of this repository: point
// MC_TEST_CARTOGRAPHY at a checkout of it. Python 3.10 or newer, with nothing else to install.
//
// Each start gets a map file of its own, so nothing one run taught the map is known to the next.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

/** The checkout of the map program, or an error that says how to name one. */
export function cartographyCheckout() {
    const dir = process.env.MC_TEST_CARTOGRAPHY;
    if (!dir || !existsSync(path.join(dir, 'main.py')))
        throw new Error('Set MC_TEST_CARTOGRAPHY to a checkout of https://github.com/milkucha/cartography-service');
    return path.resolve(dir);
}

/**
 * Starts the map program on a port of its own, with a fresh map file.
 * @param {object} [options]
 * @param {number} [options.port] - its HTTP port
 * @param {string} [options.world] - a world save to read terrain from (only the route scout uses one: a save
 *   holds land the bot never saw)
 * @param {string} [options.python] - the Python to run it with
 * @returns {Promise<{url: string, port: number, db: string, log: string, stop: () => Promise<void>}>}
 */
export async function startCartography({ port = 8190, world = null, python = process.env.MC_TEST_PYTHON || 'python3' } = {}) {
    const dir = cartographyCheckout();
    const db = path.join(mkdtempSync(path.join(tmpdir(), 'cartography-')), 'map.db');
    // Without a save it runs on what the bot sends; `--world` must still name a folder, so an empty one.
    const args = ['main.py', '--port', String(port), '--db', db, '--world', world ?? path.dirname(db)];
    const child = spawn(python, args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    child.stdout.on('data', data => { log += data; });
    child.stderr.on('data', data => { log += data; });
    const url = `http://127.0.0.1:${port}`;
    const started = Date.now();
    for (;;) {
        if (child.exitCode !== null) throw new Error(`the map program stopped at start:\n${log.slice(-2000)}`);
        try {
            const response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1000) });
            if (response.ok) break;
        } catch { /* not listening yet */ }
        if (Date.now() - started > 30000) { child.kill(); throw new Error(`the map program never answered:\n${log.slice(-2000)}`); }
        await delay(200);
    }
    return {
        url, port, db,
        get log() { return log; },
        stop: async () => {
            if (child.exitCode !== null) return;
            child.kill('SIGTERM');
            const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
            await once(child, 'exit');
            clearTimeout(timer);
        },
    };
}
